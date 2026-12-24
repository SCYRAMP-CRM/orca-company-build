// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WebNotes } from './WebNotes'
import { NotesError, type CrmNote, type NotesClient } from './web-notes-client'

const note = (id: string, title: string, content = ''): CrmNote => ({
  id,
  title,
  content,
  createdAt: '2026-12-18T10:00:00Z',
  updatedAt: '2026-12-18T10:30:00Z'
})

function fakeClient(
  over: Partial<NotesClient> = {}
): NotesClient & { [K in keyof NotesClient]: ReturnType<typeof vi.fn> } {
  return {
    load: vi.fn(async () => ({
      userId: 'u1',
      notes: [note('a', 'Alpha', 'first'), note('b', 'Beta')]
    })),
    create: vi.fn(async (_user: string, title: string) => note('new', title)),
    update: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    reorder: vi.fn(async () => {}),
    signIn: vi.fn(async () => 'ok' as const),
    signOut: vi.fn(async () => {}),
    ...over
  } as never
}

afterEach(cleanup)

describe('WebNotes', () => {
  it('shows the notebook: list, first note open, count', async () => {
    render(<WebNotes client={fakeClient()} onClose={() => {}} />)
    expect(await screen.findByDisplayValue('Alpha')).toBeTruthy()
    expect(screen.getByDisplayValue('first')).toBeTruthy()
    expect(screen.getByText('2 notes')).toBeTruthy()
    expect(screen.getByRole('dialog', { name: 'Notes' }).className).toContain('fixed inset-0')
  })

  it('saves an edit with the Save button and marks it saved', async () => {
    const client = fakeClient()
    render(<WebNotes client={client} onClose={() => {}} />)
    const text = await screen.findByDisplayValue('first')
    fireEvent.change(text, { target: { value: 'first, edited' } })
    expect(screen.getByText('Unsaved')).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Save$/ }))
    })
    expect(client.update).toHaveBeenCalledWith('a', { title: 'Alpha', content: 'first, edited' })
    expect(screen.getByText('Saved')).toBeTruthy()
  })

  it('creates a note named for now at the top and opens it', async () => {
    const client = fakeClient()
    render(<WebNotes client={client} onClose={() => {}} />)
    await screen.findByDisplayValue('Alpha')
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: /New note/ })[0])
    })
    expect(client.create).toHaveBeenCalledWith(
      'u1',
      expect.stringMatching(/^\d\d\/\d\d\/\d{4} \d\d:\d\d$/)
    )
    expect(screen.getByText('3 notes')).toBeTruthy()
    expect(document.querySelector('[data-note-id]')?.getAttribute('data-note-id')).toBe('new')
  })

  it('deletes only after the second tap, then opens the next note', async () => {
    const client = fakeClient()
    render(<WebNotes client={client} onClose={() => {}} />)
    await screen.findByDisplayValue('Alpha')
    fireEvent.click(screen.getByRole('button', { name: 'Delete note' }))
    expect(client.remove).not.toHaveBeenCalled()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Delete this note' }))
    })
    expect(client.remove).toHaveBeenCalledWith('a')
    expect(screen.getByDisplayValue('Beta')).toBeTruthy()
    expect(screen.getByText('1 note')).toBeTruthy()
  })

  it('Keep cancels a delete', async () => {
    const client = fakeClient()
    render(<WebNotes client={client} onClose={() => {}} />)
    await screen.findByDisplayValue('Alpha')
    fireEvent.click(screen.getByRole('button', { name: 'Delete note' }))
    fireEvent.click(screen.getByRole('button', { name: 'Keep' }))
    expect(screen.queryByRole('button', { name: 'Delete this note' })).toBeNull()
    expect(client.remove).not.toHaveBeenCalled()
  })

  it('filters the list by search and switches reordering off', async () => {
    render(<WebNotes client={fakeClient()} onClose={() => {}} />)
    await screen.findByDisplayValue('Alpha')
    fireEvent.change(screen.getByLabelText('Search notes…'), { target: { value: 'bet' } })
    expect(document.querySelectorAll('[data-note-id]')).toHaveLength(1)
    expect(screen.getByText(/Clear the search to drag notes/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Search notes…'), { target: { value: 'zzz' } })
    expect(screen.getByText('Nothing matches that search.')).toBeTruthy()
  })

  it('Escape saves an unsaved note, then closes', async () => {
    const client = fakeClient()
    const onClose = vi.fn()
    render(<WebNotes client={client} onClose={onClose} />)
    fireEvent.change(await screen.findByDisplayValue('first'), { target: { value: 'changed' } })
    await act(async () => {
      fireEvent.keyDown(window, { key: 'Escape' })
    })
    expect(client.update).toHaveBeenCalledWith('a', { title: 'Alpha', content: 'changed' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('stays open and says so when the save fails', async () => {
    const client = fakeClient({
      update: vi.fn(async () => {
        throw new Error('x')
      })
    })
    const onClose = vi.fn()
    render(<WebNotes client={client} onClose={onClose} />)
    fireEvent.change(await screen.findByDisplayValue('first'), { target: { value: 'changed' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Close notes' }))
    })
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toContain('could not be saved')
  })

  it('Alt+N inside the notes closes them; Escape in an inner menu does not', async () => {
    const onClose = vi.fn()
    render(<WebNotes client={fakeClient()} onClose={onClose} />)
    await screen.findByDisplayValue('Alpha')
    const menu = document.createElement('div')
    menu.setAttribute('role', 'menu')
    screen.getByRole('dialog', { name: 'Notes' }).appendChild(menu)
    await act(async () => {
      fireEvent.keyDown(window, { key: 'Escape' })
    })
    expect(onClose).not.toHaveBeenCalled()
    menu.remove()
    await act(async () => {
      fireEvent.keyDown(window, { key: 'n', code: 'KeyN', altKey: true })
    })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('says notes are off when there is no client', async () => {
    render(<WebNotes client={null} onClose={() => {}} />)
    expect(await screen.findByText('Notes are not turned on for this computer.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })
})

describe('WebNotes sign-in on the Build web app', () => {
  it('shows a sign-in form when signed out, then loads the notes after a good sign-in', async () => {
    let signedIn = false
    const client = fakeClient({
      load: vi.fn(async () => {
        if (!signedIn) {
          throw new NotesError('signed-out', 'Sign in')
        }
        return { userId: 'u1', notes: [note('a', 'Alpha')] }
      }),
      signIn: vi.fn(async () => {
        signedIn = true
        return 'ok' as const
      })
    })
    render(<WebNotes client={client} onClose={() => {}} />)
    const name = await screen.findByLabelText('CRM user name or email')
    const password = screen.getByLabelText('Password') as HTMLInputElement
    expect(password.type).toBe('password')
    fireEvent.change(name, { target: { value: 'me@example.test' } })
    fireEvent.change(password, { target: { value: 'secret words' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    })
    expect(client.signIn).toHaveBeenCalledWith('me@example.test', 'secret words')
    expect(await screen.findByDisplayValue('Alpha')).toBeTruthy()
  })

  it('says why a sign-in failed, clears the password and keeps the form', async () => {
    const client = fakeClient({
      load: vi.fn(async () => {
        throw new NotesError('signed-out', 'Sign in')
      }),
      signIn: vi.fn(async () => 'wrong' as const)
    })
    render(<WebNotes client={client} onClose={() => {}} />)
    fireEvent.change(await screen.findByLabelText('CRM user name or email'), {
      target: { value: 'me' }
    })
    const password = screen.getByLabelText('Password') as HTMLInputElement
    fireEvent.change(password, { target: { value: 'nope' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    })
    expect(screen.getByRole('alert').textContent).toContain('Sign-in failed')
    expect(password.value).toBe('')
  })

  it('signs out from the header and returns to the form', async () => {
    let out = false
    const client = fakeClient({
      load: vi.fn(async () => {
        if (out) {
          throw new NotesError('signed-out', 'Sign in')
        }
        return { userId: 'u1', notes: [note('a', 'Alpha')] }
      }),
      signOut: vi.fn(async () => {
        out = true
      })
    })
    render(<WebNotes client={client} onClose={() => {}} />)
    await screen.findByDisplayValue('Alpha')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    })
    expect(client.signOut).toHaveBeenCalled()
    expect(await screen.findByLabelText('Password')).toBeTruthy()
  })

  it('says notes are off when the server has the relay switched off', async () => {
    const client = fakeClient({
      load: vi.fn(async () => {
        throw new NotesError('unavailable', 'off')
      })
    })
    render(<WebNotes client={client} onClose={() => {}} />)
    expect(await screen.findByText('Notes are not turned on for this computer.')).toBeTruthy()
  })
})
