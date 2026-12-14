import { keyboardOverlap } from '../useKeyboardFrame'

it('compensates only the covered part, even after Android already resized the window', () => {
  const keyboard = { screenY: 455, height: 345, screenX: 0, width: 360 }
  expect(keyboardOverlap({ y: 0, height: 800 }, keyboard)).toBe(345)
  expect(keyboardOverlap({ y: 30, height: 425 }, keyboard)).toBe(0)
  expect(keyboardOverlap({ y: 30, height: 470 }, keyboard)).toBe(45)
  expect(keyboardOverlap({ y: 0, height: 800 })).toBe(0)
})

it('includes the navigation bar when the Android keyboard height excludes it', () => {
  const keyboard = { screenY: 455, height: 345 - 48, screenX: 0, width: 360 }
  expect(keyboardOverlap({ y: 0, height: 800 }, keyboard)).toBe(345)
  expect(keyboardOverlap({ y: 0, height: 455 }, keyboard)).toBe(0)
})
