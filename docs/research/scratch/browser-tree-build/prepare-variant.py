"""Patch a throwaway source snapshot for profiling, sharding and Montgomery storage."""
from pathlib import Path
import sys

scripts, repo = (Path(x).resolve() for x in sys.argv[1:])
if (repo / ".git").exists():
    sys.exit("use a git archive or other disposable copy without .git")

def edit(source, pairs, append=""):
    path = repo / source
    text = path.read_text()
    for old, new in pairs:
        assert text.count(old) == 1, old
        text = text.replace(old, new)
    path.write_text(text + append)

for module in ("tree", "poseidon7"):
    source = repo / f"device-core/checks/src/{module}.rs"
    (repo / f"{module}-base.rs").write_bytes(source.read_bytes())

reactor = (scripts / "reactor-experiment.rs").read_text()
original = (repo / "device-core/prover/examples/browser-proof.rs").read_text()
begin = original.index("    /// The input is a stream")
end = original.index("    /// Read the public values", begin)
example = repo / "device-core/checks/examples/tree-reactor.rs"
example.parent.mkdir(exist_ok=True)
base = """mod reactor {
    use iamreal_device_checks::{
        field::Fe, key::Key, poseidon7::Poseidon7,
        tree::{DEPTH, TreeResult, build_tree},
    };
""" + original[begin:end]
example.write_text(base + "}\n")
(repo / "tree-reactor-base.rs").write_text(base + "}\n")
(repo / "tree-reactor-variant.rs").write_text(base + reactor + "}\n")
edit("device-core/checks/Cargo.toml", [('[lints.rust]\nunsafe_code = "forbid"\n', "")], '''
[[example]]
name = "tree-reactor"
crate-type = ["cdylib"]
''')
edit("device-core/checks/src/poseidon7.rs", [], (scripts / "montgomery-experiment.rs").read_text())
edit("device-core/checks/src/tree.rs", [
    ("struct Builder<'a, H: TreeHash> {", """pub trait NodeHash {
    type Value: Copy + Default;
    fn leaf(&mut self, key: Key) -> Result<Self::Value, HashFailed>;
    fn branch(&mut self, left: Self::Value, right: Self::Value) -> Result<Self::Value, HashFailed>;
}

struct Canonical<'a, H>(&'a mut H);
impl<H: TreeHash> NodeHash for Canonical<'_, H> {
    type Value = Fe;
    fn leaf(&mut self, key: Key) -> Result<Fe, HashFailed> {
        self.0.hash(&[key.to_fe(), fe_of_u64(1), fe_of_u64(1)])
    }
    fn branch(&mut self, left: Fe, right: Fe) -> Result<Fe, HashFailed> {
        self.0.hash(&[left, right])
    }
}

struct Builder<'a, H: NodeHash> {"""),
    ("siblings: Vec<Fe>,\n    end: Option<PathEnd>,\n}\n\nimpl<H: TreeHash> Builder<'_, H>", """siblings: Vec<H::Value>,
    end: Option<PathEnd>,
}

impl<H: NodeHash> Builder<'_, H>"""),
    ("on_path: bool) -> Result<Fe, TreeError>", "on_path: bool) -> Result<H::Value, TreeError>"),
    ("                Ok(ZERO)", "                Ok(H::Value::default())"),
    ("self.hash.hash(&[key.to_fe(), fe_of_u64(1), fe_of_u64(1)])", "self.hash.leaf(*key)"),
    ("self.hash.hash(&[left, right])", "self.hash.branch(left, right)"),
    ("    let mut builder = Builder {\n        hash,", """    let mut canonical = Canonical(hash);
    let mut builder = Builder {
        hash: &mut canonical,"""),
    ("    groups: &[Vec<Key>],", "    groups: &[impl Group],"),
    ("(part.root, group.len())", "(part.root, group.count())"),
    (".find_map(|(_, group)| group.first())", ".find_map(|(_, group)| group.first_key())"),
], (scripts / "tree-experiment.rs").read_text() + """
pub fn build_montgomery_tree(
    keys: &mut [Key],
    target: Key,
    hash: &mut crate::poseidon7::MontgomeryPoseidon,
) -> Result<TreeResult, TreeError> {
    use crate::poseidon7::encode_element;
    let mut builder = Builder {
        hash,
        target: Some(target),
        siblings: vec![Default::default(); DEPTH],
        end: None,
    };
    let root = encode_element(builder.node(keys, 0, true)?);
    let end = builder.end.ok_or(TreeError::Hash)?;
    let (is_old0, old_key, old_value) = match end {
        PathEnd::InTree => return Ok(TreeResult::InTree { root }),
        PathEnd::Empty => (true, ZERO, ZERO),
        PathEnd::Leaf(key) => (false, key.to_fe(), fe_of_u64(1)),
    };
    Ok(TreeResult::Absent(AbsenceProof {
        root,
        siblings: builder.siblings.into_iter().map(encode_element).collect(),
        is_old0,
        old_key,
        old_value,
    }))
}
""")
