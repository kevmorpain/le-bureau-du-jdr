interface ClassSpellFilters {
  /** Class of the character. The private catalog finds by itself the class whose list it uses. */
  classId: number | null | undefined
  /** Class whose list it uses, which the public catalog finds by name. */
  listClassName: string
  subclassId?: number | null
  backgroundId?: number | null
}

/** Only an id tells a private class from a public one of the same name. */
export const getClassSpellQuery = (hasPrivateContent: boolean, { classId, listClassName, subclassId, backgroundId }: ClassSpellFilters) =>
  hasPrivateContent
    ? { classId: classId ?? 0, subclassId: subclassId ?? undefined, backgroundId: backgroundId ?? undefined }
    : { className: listClassName, subclassId: subclassId ?? undefined }
