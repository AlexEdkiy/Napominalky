import { useCallback, useEffect, useRef, useState } from 'react'
import { Keyboard, Platform, useWindowDimensions, type KeyboardMetrics, type View } from 'react-native'

interface Frame { y: number; height: number }

/** Android may already have resized the window. Only compensate the remaining overlap. */
export function keyboardOverlap(frame: Frame, keyboard?: KeyboardMetrics): number {
  if (!keyboard || keyboard.height <= 0) return 0
  const covered = Number.isFinite(keyboard.screenY)
    ? frame.y + frame.height - keyboard.screenY
    : keyboard.height
  // RN Android subtracts the navigation bar from height. screenY includes its
  // effect on an edge-to-edge window, so capping by height clips the footer.
  return Math.max(0, Math.min(covered, frame.height))
}

/** Attach to the full-height container. Change padding inside it, never its own height. */
export function useKeyboardFrame() {
  const ref = useRef<View>(null)
  const { height } = useWindowDimensions()
  const [frame, setFrame] = useState<Frame>()
  const [keyboard, setKeyboard] = useState(() => Keyboard.metrics?.())
  const measure = useCallback(() => {
    ref.current?.measureInWindow?.((_x, y, _w, h) => {
      if (h > 0) setFrame({ y, height: h })
    })
  }, [])
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', e => {
      setKeyboard(e.endCoordinates)
      measure()
    })
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboard(undefined))
    const change = Platform.OS === 'ios'
      ? Keyboard.addListener('keyboardWillChangeFrame', e => setKeyboard(e.endCoordinates))
      : undefined
    return () => {
      show.remove()
      hide.remove()
      change?.remove()
    }
  }, [measure])
  const bounds = frame ?? { y: 0, height }
  const overlap = keyboardOverlap(bounds, keyboard)
  return {
    frameProps: { ref, collapsable: false, onLayout: measure },
    overlap,
    visibleHeight: bounds.height - overlap,
    keyboardOpen: !!keyboard && keyboard.height > 0,
  }
}
