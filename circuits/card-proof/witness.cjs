// Run the witness calculator generated alongside this circuit's R1CS.
const fs = require("node:fs");
const path = require("node:path");

async function main() {
    const base = path.resolve(process.argv[2]);
    const calculate = require(path.join(path.dirname(base), "witness_calculator.js"));
    const calculator = await calculate(fs.readFileSync(base));
    const input = JSON.parse(fs.readFileSync(0, "utf8"));
    const witness = await calculator.calculateWTNSBin(input, 1);
    process.stdout.write(witness);
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
