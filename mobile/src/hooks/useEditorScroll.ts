import { useRef, useState } from 'react'
import type { LayoutChangeEvent, ScrollView } from 'react-native'

/** Keep the focused editor inside the scrollable space left by the fixed action bars. */
export function useEditorScroll() {
  const ref = useRef<ScrollView>(null)
  const focused = useRef<'title' | 'body' | null>(null)
  const bodyY = useRef(0)
  const [height, setHeight] = useState(0)

  const reveal = (): void => {
    if (!focused.current) return
    const y = focused.current === 'body' ? Math.max(0, bodyY.current - 8) : 0
    ref.current?.scrollTo?.({ y, animated: false })
  }
  const onLayout = (event: LayoutChangeEvent): void => {
    setHeight(event.nativeEvent.layout.height)
    reveal()
  }
  const onBodyLayout = (event: LayoutChangeEvent): void => {
    bodyY.current = event.nativeEvent.layout.y
    if (focused.current === 'body') reveal()
  }
  const focus = (field: 'title' | 'body') => () => {
    focused.current = field
    reveal()
  }
  const blur = (): void => { focused.current = null }

  return {
    scroll: { ref, onLayout },
    onBodyLayout,
    title: { onFocus: focus('title'), onBlur: blur },
    body: { onFocus: focus('body'), onBlur: blur, scrollEnabled: true },
    // The native multiline control scrolls its caret, including edits in the middle.
    maxHeight: height > 0 ? Math.max(48, height - 20) : undefined,
  }
}
