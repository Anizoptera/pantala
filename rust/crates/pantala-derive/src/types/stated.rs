//! What `#[ts(as = "..")]` and `#[ts(type = "..")]` on a whole type say.

use quote::quote;
use syn::{Expr, Type};

use crate::{DerivedTS, attr::ContainerAttr, deps::Dependencies};

pub(crate) fn type_as(attr: &impl ContainerAttr, ts_name: Expr, type_as: &Type) -> DerivedTS {
    let crate_rename = attr.crate_rename();
    let mut dependencies = Dependencies::new(crate_rename.clone());
    dependencies.append_from(type_as);

    DerivedTS {
        dependencies,
        is_enum: quote!(<#type_as as #crate_rename::TS>::IS_ENUM),
        ..attr.declare(
            ts_name,
            quote!(<#type_as as #crate_rename::TS>::inline(cfg)),
        )
    }
}

/// Nobody knows whether the text names an enum, so `is_enum` says what the Rust type is.
pub(crate) fn type_override(
    attr: &impl ContainerAttr,
    ts_name: Expr,
    text: &str,
    is_enum: bool,
) -> DerivedTS {
    DerivedTS {
        is_enum: quote!(#is_enum),
        ..attr.declare(ts_name, quote!(#text.to_owned()))
    }
}
