// Included once per generated circuit. Headers shared by the two
// calculators are included before the anonymous namespace.
#include <algorithm>
#include <atomic>
#include <condition_variable>
#include <cstdio>
#include <cstdlib>
#include <cstdint>
#include <cstring>
#include <functional>
#include <gmp.h>
#include <iomanip>
#include <iostream>
#include <map>
#include <memory>
#include <mutex>
#include <sstream>
#include <string>
#include <sys/types.h>
#include <thread>
#include <vector>
#include "fr.hpp"

extern bool Fr_init();

namespace {
#include "circom.hpp"
#include "calcwit.hpp"

struct Unsatisfied {};
struct InvalidData {};

void check(bool condition) {
    if (!condition) throw Unsatisfied{};
}

void wipe(void* data, size_t len) {
    auto* bytes = static_cast<volatile uint8_t*>(data);
    while (len-- != 0) *bytes++ = 0;
}

void free_component(Circom_Component& component) {
    delete[] component.subcomponents;
    delete[] component.subcomponentsParallel;
    delete[] component.outputIsSet;
    delete[] component.mutexes;
    delete[] component.cvs;
    delete[] component.sbct;
}

class Reader {
    const uint8_t* data;
    size_t remaining;

public:
    Reader(const uint8_t* bytes, size_t len) : data(bytes), remaining(len) {}

    template<typename T>
    void read(T* into, size_t count) {
        if (count > remaining / sizeof(T)) throw InvalidData{};
        size_t len = count * sizeof(T);
        if (len != 0) std::memcpy(into, data, len);
        data += len;
        remaining -= len;
    }

    u32 word() {
        u32 value;
        read(&value, 1);
        return value;
    }

    void finish() {
        if (remaining != 0) throw InvalidData{};
    }
};

struct FieldDefinitions {
    std::vector<IOFieldDef> fields;
    std::vector<std::vector<u32>> lengths;

    explicit FieldDefinitions(Reader& reader) {
        const auto count = reader.word();
        fields.resize(count);
        lengths.resize(count);
        for (u32 index = 0; index < count; ++index) {
            auto& field = fields[index];
            auto& dimensions = lengths[index];
            field.offset = reader.word();
            field.len = reader.word();
            dimensions.resize(field.len);
            reader.read(dimensions.data(), dimensions.size());
            field.lengths = dimensions.data();
            field.size = reader.word();
            field.busId = reader.word();
        }
    }
};

struct Signal {
    uint64_t hash;
    const uint8_t (*values)[32];
    size_t len;
};

extern "C" int WITNESS_FUNCTION(
    const uint8_t* data, size_t len, const Signal* signals, size_t count,
    uint8_t (*out)[32], size_t out_count
) noexcept {
    static_assert(__BYTE_ORDER__ == __ORDER_LITTLE_ENDIAN__, "circom data and witness need little-endian");
    static_assert(sizeof(FrRawElement) == 32, "Tom-256 field representation");
    try {
        if (out_count != get_size_of_witness() || get_size_of_bus_field_map() != 0) {
            return 2;
        }

        // The caller is serialized by the Rust prover lock.
        Fr_init();
        Reader reader(data, len);
        std::vector<HashSignalInfo> input_map(get_size_of_input_hashmap());
        std::vector<u64> witness_map(get_size_of_witness());
        std::vector<FrElement> constants(get_size_of_constants());
        std::vector<u32> ids(get_size_of_io_map());
        reader.read(input_map.data(), input_map.size());
        reader.read(witness_map.data(), witness_map.size());
        reader.read(constants.data(), constants.size());
        reader.read(ids.data(), ids.size());

        // The generated calculator indexes its signal array directly.
        const u64 signal_start = get_main_input_signal_start();
        const u64 signal_end = signal_start + get_main_input_signal_no();
        for (const auto& entry : input_map) {
            if (entry.signalid == 0) continue;
            if (entry.signalid < signal_start || entry.signalid >= signal_end
                || entry.signalsize > signal_end - entry.signalid) return 2;
        }
        if (std::any_of(witness_map.begin(), witness_map.end(), [](u64 wire) {
                return wire >= get_total_signal_no();
            })) return 2;

        Circom_Circuit circuit{};
        circuit.InputHashMap = input_map.data();
        circuit.witness2SignalList = witness_map.data();
        circuit.circuitConstants = constants.data();
        std::vector<FieldDefinitions> definitions;
        definitions.reserve(ids.size());
        for (auto id : ids) {
            definitions.emplace_back(reader);
            auto& fields = definitions.back().fields;
            circuit.templateInsId2IOSignalInfo.emplace(id, IOFieldDefPair{
                static_cast<u32>(fields.size()), fields.data(),
            });
        }
        reader.finish();

        Circom_CalcWit calculator(&circuit, 1);
        for (size_t i = 0; i < count; ++i) {
            const auto& signal = signals[i];
            if (calculator.getInputSignalSize(signal.hash) != signal.len) return 2;
            for (size_t j = 0; j < signal.len; ++j) {
                FrElement value{};
                value.type = Fr_LONG;
                auto* repr = reinterpret_cast<uint8_t*>(value.longVal);
                for (size_t k = 0; k < 32; ++k) repr[k] = signal.values[j][31 - k];
                calculator.setInputSignal(signal.hash, j, value);
                wipe(&value, sizeof(value));
            }
        }
        if (calculator.getRemaingInputsToBeSet() != 0) return 2;
        for (size_t i = 0; i < out_count; ++i) {
            FrElement wire{}, normal{};
            calculator.getWitness(i, &wire);
            Fr_toLongNormal(&normal, &wire);
            std::memcpy(out[i], normal.longVal, 32);
            wipe(&wire, sizeof(wire));
            wipe(&normal, sizeof(normal));
        }
        return 0;
    } catch (const Unsatisfied&) {
        return 1;
    } catch (...) {
        return 2;
    }
}

// The generated calculator and circuit follow in this namespace.
