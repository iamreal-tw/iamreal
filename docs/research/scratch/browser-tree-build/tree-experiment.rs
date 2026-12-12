// The shard merger only needs a count and, for singleton subtrees, a key.
pub trait Group {
    fn count(&self) -> usize;
    fn first_key(&self) -> Option<&Key>;
}

impl Group for Vec<Key> {
    fn count(&self) -> usize {
        self.len()
    }
    fn first_key(&self) -> Option<&Key> {
        self.first()
    }
}

impl Group for (usize, Key) {
    fn count(&self) -> usize {
        self.0
    }
    fn first_key(&self) -> Option<&Key> {
        (self.0 == 1).then_some(&self.1)
    }
}

pub fn encode_part(part: Part, output: &mut [Fe]) {
    output[0] = part.root;
    output[1..=DEPTH].copy_from_slice(&part.siblings);
    output[DEPTH + 1][31] = match part.end {
        None => 0,
        Some(PathEnd::Empty) => 1,
        Some(PathEnd::InTree) => 2,
        Some(PathEnd::Leaf(key)) => {
            output[DEPTH + 2] = key.to_fe();
            3
        }
    };
}

pub fn decode_part(input: &[Fe]) -> Part {
    Part {
        root: input[0],
        siblings: input[1..=DEPTH].to_vec(),
        end: match input[DEPTH + 1][31] {
            0 => None,
            1 => Some(PathEnd::Empty),
            2 => Some(PathEnd::InTree),
            3 => Some(PathEnd::Leaf(
                Key::from_unsigned(&input[DEPTH + 2][12..]).unwrap(),
            )),
            _ => panic!("invalid part"),
        },
    }
}
