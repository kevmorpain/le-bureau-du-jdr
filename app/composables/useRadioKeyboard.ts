interface RadioKeyboardOptions<T> {
  values: () => T[]
  model: Ref<T | undefined>
  buttons: Readonly<Ref<HTMLButtonElement[] | null>>
}

const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }

export const useRadioKeyboard = <T>({ values, model, buttons }: RadioKeyboardOptions<T>) => {
  const getTabindex = (value: T, index: number) =>
    value === model.value || (model.value === undefined && index === 0) ? 0 : -1

  const handleKeydown = (event: KeyboardEvent, index: number) => {
    const step = STEP[event.key]
    if (!step) return
    event.preventDefault()
    const all = values()
    const next = (index + step + all.length) % all.length
    model.value = all[next]!
    buttons.value?.[next]?.focus()
  }

  return { getTabindex, handleKeydown }
}
