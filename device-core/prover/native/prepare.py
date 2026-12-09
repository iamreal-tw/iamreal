"""Join the pinned circom C++ output and the in-memory witness entry point."""

import re
import sys
from pathlib import Path

directory = Path(sys.argv[1])
name = directory.stem.removesuffix("_cpp")
circuit = (directory / f"{name}.cpp").read_text()
runtime = (directory / "calcwit.cpp").read_text()


def replace_once(source, old, new):
    if source.count(old) != 1:
        raise ValueError(f"unexpected circom output around {old}")
    return source.replace(old, new)


# Preserve circom checks and convert their failure to a private error.
circuit = re.sub(r'^if \(!Fr_isTrue\([^\n]+std::cout << "Failed assert[^\n]+\n', "", circuit, flags=re.M)
circuit = re.sub(r"\bassert\(", "check(", circuit)
runtime = re.sub(r"^\s*fprintf\(stderr,[^\n]+\n", "\n", runtime, flags=re.M)
runtime = re.sub(r"\bassert\(", "check(", runtime)

# A failed witness can leave live components. Track the releases made by
# circom to free the remaining allocations in the calculator destructor.
circuit, releases = re.subn(
    r"delete \[\](ctx->componentMemory\[pos\]\.\w+);",
    r"{ delete[] \1; \1 = nullptr; }",
    circuit,
)
if releases != 6:
    raise ValueError("unexpected circom component releases")
runtime = replace_once(
    runtime, "  // ...\n}", """  for (uint i = 0; i < get_number_of_components(); i++) {
    free_component(componentMemory[i]);
  }
  wipe(signalValues, get_total_signal_no() * sizeof(FrElement));
  delete[] componentMemory;
  delete[] signalValues;
  delete[] inputSignalAssigned;
}""",
)
# Make the constructor exception-safe if either large allocation fails.
runtime = replace_once(runtime,
    "  inputSignalAssigned = new bool[inputSignalAssignedCounter];",
    "  auto assigned = std::make_unique<bool[]>(inputSignalAssignedCounter);\n  inputSignalAssigned = assigned.get();",
)
runtime = replace_once(runtime,
    "  signalValues = new FrElement[get_total_signal_no()];",
    "  auto signals = std::make_unique<FrElement[]>(get_total_signal_no());\n  signalValues = signals.get();",
)
runtime = replace_once(runtime,
    "  componentMemory = new Circom_Component[get_number_of_components()];",
    "  auto components = std::make_unique<Circom_Component[]>(get_number_of_components());\n  componentMemory = components.get();",
)
runtime = replace_once(runtime, "  numThread = 0;", """  numThread = 0;
  assigned.release();
  signals.release();
  components.release();""")
bits = name.removeprefix("card_proof_rs")
if bits not in ("2048", "4096"):
    raise ValueError("unknown circuit")
print(f'#define WITNESS_FUNCTION iamreal_witness_rs{bits}')
print('#include "witness.cpp"')
for source in (runtime, circuit):
    print(re.sub(r"^#include[^\n]*\n", "", source, flags=re.M))
print("}  // namespace")
