use proc_macro2::{Delimiter, TokenStream, TokenTree};
use quote::ToTokens;
use syn::{Attribute, Fields, Item, Signature, Type, Visibility};

/// FNV-1a. It only has to change when a signature does, and the same source must always agree.
pub struct Fingerprint(pub u64);

impl Fingerprint {
    /// Only what can change the JSON: names, types and the attributes the derive reads. A comment or
    /// another derive leaves the service as it was.
    pub fn of_type(item: &Item) -> u64 {
        let read = |attrs: &mut Vec<Attribute>| {
            attrs.retain(|attr| attr.path().is_ident("serde") || attr.path().is_ident("ts"));
        };
        let fields = |fields: &mut Fields| {
            for field in fields {
                read(&mut field.attrs);
                field.vis = Visibility::Inherited;
            }
        };
        let mut item = item.clone();
        match &mut item {
            Item::Struct(item) => {
                read(&mut item.attrs);
                item.vis = Visibility::Inherited;
                fields(&mut item.fields);
            }
            Item::Enum(item) => {
                read(&mut item.attrs);
                item.vis = Visibility::Inherited;
                for variant in &mut item.variants {
                    read(&mut variant.attrs);
                    fields(&mut variant.fields);
                }
            }
            _ => {}
        }
        let mut fingerprint = Self::new();
        fingerprint.add_code(item.into_token_stream());
        fingerprint.0
    }

    pub fn new() -> Self {
        Self(0xcbf2_9ce4_8422_2325)
    }

    pub fn add(&mut self, text: &str) {
        // The zero byte keeps neighbouring texts apart.
        for byte in text.bytes().chain([0]) {
            self.0 = (self.0 ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3);
        }
    }

    pub fn add_signature(&mut self, signature: &Signature) {
        let mut signature = signature.clone();
        signature.inputs.pop_punct();
        self.add_code(signature.into_token_stream());
    }

    /// Add code by its tokens. Printing it would let a formatter rename the interface: a line
    /// break adds a trailing comma and changes the spacing between brackets.
    fn add_code(&mut self, code: TokenStream) {
        let mut tokens = code.into_iter().peekable();
        while let Some(token) = tokens.next() {
            match token {
                TokenTree::Group(group) => {
                    // `(T,)` is an array of one value in JavaScript and `(T)` is the value itself, so
                    // this one trailing comma has a meaning.
                    let single = matches!(
                        syn::parse2(TokenTree::Group(group.clone()).into()),
                        Ok(Type::Tuple(tuple)) if tuple.elems.len() == 1
                    );
                    let (open, close) = match group.delimiter() {
                        Delimiter::Parenthesis if single => ("(,", ")"),
                        Delimiter::Parenthesis => ("(", ")"),
                        Delimiter::Brace => ("{", "}"),
                        Delimiter::Bracket => ("[", "]"),
                        Delimiter::None => ("", ""),
                    };
                    self.add(open);
                    self.add_code(group.stream());
                    self.add(close);
                }
                TokenTree::Punct(comma)
                    if comma.as_char() == ','
                        && match tokens.peek() {
                            None => true,
                            Some(TokenTree::Punct(next)) => next.as_char() == '>',
                            Some(_) => false,
                        } => {}
                token => self.add(&token.to_string()),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::Fingerprint;

    fn of(signature: &str) -> u64 {
        let mut fingerprint = Fingerprint::new();
        fingerprint.add_signature(&syn::parse_str(signature).unwrap());
        fingerprint.0
    }

    #[test]
    fn a_formatter_cannot_rename_the_interface() {
        let short =
            of("fn open(key: &str, after: Option<Vec<u8>>) -> Result<Vec<Vec<u8>>, Failure>");
        let long = "fn open(
            key: &str,
            after: Option<
                Vec<u8>,
            >,
        ) -> Result<
            Vec<Vec<u8>>,
            Failure,
        >";
        assert_eq!(short, of(long));
        assert_eq!(of("fn id(&self) -> u32"), of("fn id(\n&self,\n) -> u32"));
        // These two cross differently: an array of one value and the bare value.
        assert_ne!(of("fn one() -> (Vec<u8>,)"), of("fn one() -> (Vec<u8>)"));
        assert_ne!(
            short,
            of("fn open(key: &str, after: Option<Vec<u8>>) -> Result<Vec<u8>, Failure>")
        );
    }
}
