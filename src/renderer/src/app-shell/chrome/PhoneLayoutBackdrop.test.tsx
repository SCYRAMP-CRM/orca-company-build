// @vitest-environment happy-dom

import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PhoneLayoutBackdrop, findComposerAmong } from './PhoneLayoutBackdrop'

afterEach(() => {
  cleanup()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

function addComposer(): HTMLElement {
  const box = document.createElement('div')
  box.setAttribute('data-native-chat-prompt-editor', 'true')
  box.setAttribute('contenteditable', 'true')
  box.innerHTML = '<p class="line">text</p>'
  document.body.appendChild(box)
  return box
}

describe('the phone backdrop', () => {
  it('finds the message box among the elements under a tap', () => {
    const box = addComposer()
    const inner = box.querySelector('.line')!
    expect(findComposerAmong([document.body, inner])).toBe(box)
    expect(findComposerAmong([document.body])).toBeNull()
  })

  it('closes the drawer for a tap on the dimmed area', () => {
    const onClose = vi.fn()
    const { container } = render(<PhoneLayoutBackdrop onClose={onClose} />)
    document.elementsFromPoint = () => [container.querySelector('button')!, document.body]
    fireEvent.click(container.querySelector('button')!, { clientX: 10, clientY: 10 })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('does not close the drawer when the tap is on the message box showing through', () => {
    const onClose = vi.fn()
    const box = addComposer()
    const editor = box.querySelector<HTMLElement>('.line')!
    const focus = vi.spyOn(box, 'focus')
    const { container } = render(<PhoneLayoutBackdrop onClose={onClose} />)
    document.elementsFromPoint = () => [container.querySelector('button')!, editor, box]
    fireEvent.click(container.querySelector('button')!, { clientX: 500, clientY: 300 })
    expect(onClose).not.toHaveBeenCalled()
    expect(focus).toHaveBeenCalled()
  })
})
