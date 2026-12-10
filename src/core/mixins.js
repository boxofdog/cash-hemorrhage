// A class too big for one file keeps groups of its methods in other modules,
// each written as a plain class of methods. This copies them onto the real
// class, as non-enumerable properties, exactly as if they had been written in
// its body. None of these methods use super, which would bind differently.
function addMethods(target, ...parts) {
  for (const part of parts) {
    const methods = Object.getOwnPropertyDescriptors(part.prototype);
    delete methods.constructor;
    for (const name of Object.keys(methods)) {
      if (Object.prototype.hasOwnProperty.call(target.prototype, name)) {
        throw new Error(`${target.name}.${name} is defined twice`);
      }
    }
    Object.defineProperties(target.prototype, methods);
  }
  return target;
}

export { addMethods };
