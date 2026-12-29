/** Los textos de una función en los tres idiomas. El español manda las claves;
 *  faltar una en inglés o en alemán es un error de compilación. `same`: las que
 *  se escriben igual a propósito (la prueba avisa del resto). */
export const feature = <K extends string>(
  es: Record<K, string>, en: Record<NoInfer<K>, string>, de: Record<NoInfer<K>, string>,
  same: NoInfer<K>[] = [],
): { es: Record<K, string>; en: Record<K, string>; de: Record<K, string>; same: K[] } =>
  ({ es, en, de, same });
