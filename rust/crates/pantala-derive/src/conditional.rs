//! `#[cfg(..)]` on what a module or a trait exports.
//!
//! A macro sees the condition and cannot tell whether it holds. So it writes the whole item twice, once for each
//! answer, and asks to be run again. The compiler drops one copy before that, and what is left numbers its calls and
//! names its signatures as if the condition had never been there. Builds that differ in it refuse each other.

use proc_macro2::TokenStream;
use quote::{ToTokens, quote};
use syn::{Attribute, ImplItem, Item, ItemMod, ItemTrait, TraitItem, Visibility};

pub(crate) trait Conditional: Clone + ToTokens {
    /// Keep those exported parts for which `stays` is true. It may change their attributes.
    fn retain(&mut self, stays: &mut dyn FnMut(&mut Vec<Attribute>) -> bool);
}

impl Conditional for ItemMod {
    fn retain(&mut self, stays: &mut dyn FnMut(&mut Vec<Attribute>) -> bool) {
        let public = |vis: &Visibility| matches!(vis, Visibility::Public(_));
        let Some((_, items)) = &mut self.content else {
            return;
        };
        items.retain_mut(|item| match item {
            Item::Fn(function) if public(&function.vis) => stays(&mut function.attrs),
            Item::Impl(block) if block.trait_.is_none() => {
                let stay = stays(&mut block.attrs);
                block.items.retain_mut(|item| match item {
                    ImplItem::Fn(method) if public(&method.vis) => stays(&mut method.attrs),
                    _ => true,
                });
                stay
            }
            _ => true,
        });
    }
}

impl Conditional for ItemTrait {
    fn retain(&mut self, stays: &mut dyn FnMut(&mut Vec<Attribute>) -> bool) {
        let items = std::mem::take(&mut self.items);
        self.items = items
            .into_iter()
            .filter_map(|mut item| match &mut item {
                TraitItem::Fn(method) => stays(&mut method.attrs).then_some(item),
                _ => Some(item),
            })
            .collect();
    }
}

fn condition(attr: &Attribute) -> Option<&TokenStream> {
    let list = attr.meta.require_list().ok()?;
    list.path.is_ident("cfg").then_some(&list.tokens)
}

/// Both copies for the first condition found, each under `again`, the attribute that reads the rest.
pub(crate) fn split<T: Conditional>(item: &T, again: &TokenStream) -> Option<TokenStream> {
    let mut first = None;
    item.clone().retain(&mut |attrs| {
        if first.is_none() {
            first = attrs.iter().find_map(condition).cloned();
        }
        true
    });
    let first = first?;
    let same = |attr: &Attribute| {
        condition(attr).is_some_and(|other| other.to_string() == first.to_string())
    };
    let (mut with, mut without) = (item.clone(), item.clone());
    with.retain(&mut |attrs| {
        attrs.retain(|attr| !same(attr));
        true
    });
    without.retain(&mut |attrs| !attrs.iter().any(same));
    Some(quote! {
        #[cfg(#first)]
        #[#again]
        #with

        #[cfg(not(#first))]
        #[#again]
        #without
    })
}
