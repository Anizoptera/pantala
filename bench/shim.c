typedef void* napi_env; typedef void* napi_value;
double rs_in_walk(napi_env, napi_value); napi_value rs_out_build(napi_env, unsigned int);
double in_walk(napi_env e, napi_value v) { return rs_in_walk(e, v); }
napi_value out_build(napi_env e, unsigned int id) { return rs_out_build(e, id); }
