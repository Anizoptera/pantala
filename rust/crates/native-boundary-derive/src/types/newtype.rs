use quote::quote;
use syn::{Expr, Field, Result};

use crate::{
    DerivedTS,
    attr::{Attr, ContainerAttr, FieldAttr, StructAttr},
    deps::Dependencies,
};

/// A type that is written as its only field.
pub(crate) fn newtype(attr: &StructAttr, ts_name: Expr, inner: &Field) -> Result<DerivedTS> {
    let field_attr = FieldAttr::from_field(inner, attr.direction)?;
    field_attr.assert_validity(inner)?;

    if field_attr.skip {
        return Ok(super::unit::null(attr, ts_name));
    }

    let crate_rename = attr.crate_rename();
    let inner_ty = field_attr.type_as(&inner.ty);
    let mut dependencies = Dependencies::new(crate_rename.clone());
    let inline = super::field_type(attr, &field_attr, "0", &inner_ty, &mut dependencies);

    Ok(DerivedTS {
        dependencies,
        is_enum: if field_attr.type_override.is_none() {
            quote!(<#inner_ty as #crate_rename::TS>::IS_ENUM)
        } else {
            quote!(false)
        },
        ..attr.declare(ts_name, inline)
    })
}
