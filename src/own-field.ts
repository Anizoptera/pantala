/**
 * Gives a plain object a field whose name it inherits, such as `constructor` or `__proto__`.
 * Assigning one is refused where an application froze `Object.prototype`, and `__proto__` would
 * replace the prototype. Defining every field would be slower, so ask only for these.
 */
export function ownField(record: object, name: string, value: unknown) {
  Object.defineProperty(record, name, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}
