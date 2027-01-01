use quote::quote;
use syn::Expr;

use crate::{
    DerivedTS,
    attr::{ContainerAttr, StructAttr},
};

pub(crate) fn empty_object(attr: &StructAttr, ts_name: Expr) -> DerivedTS {
    DerivedTS {
        inline_flattened: Some(quote!("{ }".to_owned())),
        ..attr.declare(ts_name, quote!("Record<symbol, never>".to_owned()))
    }
}

pub(crate) fn empty_array(attr: &StructAttr, ts_name: Expr) -> DerivedTS {
    attr.declare(ts_name, quote!("never[]".to_owned()))
}

pub(crate) fn null(attr: &StructAttr, ts_name: Expr) -> DerivedTS {
    DerivedTS {
        inline_flattened: Some(quote!("{ }".to_owned())),
        ..attr.declare(ts_name, quote!("null".to_owned()))
    }
}
