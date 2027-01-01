//! What `macro_rules!` filled in for `$t:ty` or `$n:expr`.
//!
//! It arrives in a group that nobody sees. No comparison of a spelling looks into one, and the compiler forgets it in
//! what an attribute macro prints: `$n * 2` with `1 + 2` for `$n` was 6 and becomes 5. So a type loses its group, and
//! what an operator could tear apart gets brackets.

use proc_macro2::{Delimiter, Group, TokenStream, TokenTree};
use quote::ToTokens;
use syn::{Expr, ImplItem, Item, ItemMod, ItemTrait, Result, TraitItem, Type, parse::Parse};

/// For code that is printed again. `&a` can be a type or a value here, and brackets suit both.
pub(crate) fn printed(tokens: TokenStream) -> TokenStream {
    settle(tokens, false)
}

/// For types whose spelling decides how they cross.
pub(crate) fn as_written(tokens: TokenStream) -> TokenStream {
    settle(tokens, true)
}

/// The item without such groups, signatures by the second rule and everything else by the first.
pub(crate) fn settled<T: ToTokens + Parse + Signatures>(mut item: T) -> Result<T> {
    if !any(item.to_token_stream()) {
        return Ok(item);
    }
    item.rewrite()?;
    syn::parse2(printed(item.to_token_stream()))
}

pub(crate) trait Signatures {
    fn rewrite(&mut self) -> Result<()>;
}

impl Signatures for ItemMod {
    fn rewrite(&mut self) -> Result<()> {
        for item in self.content.iter_mut().flat_map(|(_, items)| items) {
            match item {
                Item::Fn(function) => rewrite(&mut function.sig)?,
                Item::Impl(block) => {
                    rewrite(&mut *block.self_ty)?;
                    for item in &mut block.items {
                        if let ImplItem::Fn(method) = item {
                            rewrite(&mut method.sig)?;
                        }
                    }
                }
                _ => {}
            }
        }
        Ok(())
    }
}

impl Signatures for ItemTrait {
    fn rewrite(&mut self) -> Result<()> {
        for item in &mut self.items {
            if let TraitItem::Fn(method) = item {
                rewrite(&mut method.sig)?;
            }
        }
        Ok(())
    }
}

fn rewrite<T: ToTokens + Parse>(part: &mut T) -> Result<()> {
    *part = syn::parse2(as_written(part.to_token_stream()))?;
    Ok(())
}

fn settle(tokens: TokenStream, only_types: bool) -> TokenStream {
    if !any(tokens.clone()) {
        return tokens;
    }
    let settled = tokens.into_iter().map(|token| {
        let TokenTree::Group(group) = token else {
            return token.into();
        };
        let inside = settle(group.stream(), only_types);
        let delimiter = match group.delimiter() {
            Delimiter::None if is_type(&inside, only_types) => return inside,
            Delimiter::None if is_torn_apart(&inside) => Delimiter::Parenthesis,
            same => same,
        };
        let mut settled = Group::new(delimiter, inside);
        settled.set_span(group.span());
        TokenTree::from(settled).into()
    });
    settled.collect()
}

fn any(tokens: TokenStream) -> bool {
    tokens.into_iter().any(|token| match token {
        TokenTree::Group(group) => group.delimiter() == Delimiter::None || any(group.stream()),
        _ => false,
    })
}

fn is_type(inside: &TokenStream, only_types: bool) -> bool {
    match syn::parse2(inside.clone()) {
        // How `syn` reads `A + B`.
        Ok(Type::TraitObject(object)) => object.dyn_token.is_some(),
        Ok(Type::Reference(_)) => only_types,
        parsed => parsed.is_ok(),
    }
}

/// No block, because a function's body stays one, and no assignment, because an attribute looks like it.
fn is_torn_apart(inside: &TokenStream) -> bool {
    matches!(
        syn::parse2(inside.clone()),
        Ok(Expr::Binary(_)
            | Expr::Cast(_)
            | Expr::Closure(_)
            | Expr::If(_)
            | Expr::Match(_)
            | Expr::Range(_)
            | Expr::Reference(_)
            | Expr::Struct(_)
            | Expr::Unary(_))
    )
}
