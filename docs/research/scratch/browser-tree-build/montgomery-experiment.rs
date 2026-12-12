// Reuse Builder and the same permutations, storing internal nodes in Montgomery form.
pub struct MontgomeryPoseidon;

pub fn decode_element(value: &Fe) -> Result<Element, HashFailed> {
    Option::from(Element::from_repr((*value).into())).ok_or(HashFailed)
}

pub fn encode_element(value: Element) -> Fe {
    value.to_repr().into()
}

impl crate::tree::NodeHash for MontgomeryPoseidon {
    type Value = Element;

    fn leaf(&mut self, key: crate::key::Key) -> Result<Element, HashFailed> {
        Ok(LEAF.permute([
            Element::ZERO,
            decode_element(&key.to_fe())?,
            Element::ONE,
            Element::ONE,
        ])[0])
    }

    fn branch(&mut self, left: Element, right: Element) -> Result<Element, HashFailed> {
        Ok(BRANCH.permute([Element::ZERO, left, right])[0])
    }
}

pub fn build_montgomery_tree(
    keys: &mut [crate::key::Key],
    target: crate::key::Key,
) -> Result<crate::tree::TreeResult, crate::tree::TreeError> {
    crate::tree::build_montgomery_tree(keys, target, &mut MontgomeryPoseidon)
}
