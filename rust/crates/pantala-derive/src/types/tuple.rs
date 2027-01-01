use quote::quote;
use syn::{Expr, FieldsUnnamed, Result};

use crate::{
    DerivedTS,
    attr::{Attr, ContainerAttr, FieldAttr, StructAttr},
    deps::Dependencies,
};

pub(crate) fn tuple(attr: &StructAttr, ts_name: Expr, fields: &FieldsUnnamed) -> Result<DerivedTS> {
    let mut formatted_fields = Vec::new();
    let mut dependencies = Dependencies::new(attr.crate_rename());
    for (index, field) in fields.unnamed.iter().enumerate() {
        let field_attr = FieldAttr::from_field(field, attr.direction)?;
        field_attr.assert_validity(field)?;

        if field_attr.skip {
            continue;
        }

        let (is_optional, ty) = crate::optional::of_field(attr, field, &field_attr);
        let place = index.to_string();
        let printed = super::field_type(attr, &field_attr, &place, &ty, &mut dependencies);
        formatted_fields.push(quote! {
            if #is_optional {
                ::std::format!("({})?", #printed)
            } else {
                #printed
            }
        });
    }

    let inline = quote! {
        ::std::format!(
            "{}[{}]",
            cfg.readonly("readonly "),
            [#(#formatted_fields),*].join(", ")
        )
    };
    Ok(DerivedTS {
        dependencies,
        ..attr.declare(ts_name, inline)
    })
}
