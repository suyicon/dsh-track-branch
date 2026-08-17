// @vitest-environment jsdom
/**
 * DOM smoke tests for the trajectory injector: with no session bound, the
 * injector must never render a tree switcher chip next to the search box,
 * and toolbar re-renders must not resurrect it. The remaining tests drive a
 * full rollback/restore apply through the injected row buttons and confirm
 * the success toast and both confirm modals carry no tree wording, and the
 * toast fades out after ~1s.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { BranchApi } from '../src/client/api.ts'
import { startBranchInjection } from '../src/client/inject.ts'

const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms))

function stubContext(): Parameters<typeof startBranchInjection>[0] {
  return {
    sessions: {
      list: {
        getSnapshot: () => ({ current: undefined, byId: {} }),
        subscribe: () => () => {},
      },
      binding: () => undefined,
    },
  } as unknown as Parameters<typeof startBranchInjection>[0]
}

function applyContext(snapshot: unknown): Parameters<typeof startBranchInjection>[0] {
  const binding = {
    session: {
      getSnapshot: () => ({ views: new Map<string, unknown>([['trajectory', snapshot]]) }),
      subscribe: () => () => {},
    },
  }
  return {
    sessions: {
      list: { subscribe: () => () => {}, getSnapshot: () => ({ current: 's1', byId: {} }) },
      binding: (id: string) => (id === 's1' ? binding : undefined),
    },
  } as unknown as Parameters<typeof startBranchInjection>[0]
}

const stubApi = {
  preview: async () => ({ ok: true, value: [] }),
  apply: async () => ({ ok: true, value: { written: 1, deleted: 0, failed: 0 } }),
} as unknown as BranchApi

/** One settled write tool call: projects to a single tool row with a write op. */
const writeSnapshot = {
  eventNodes: [
    {
      kind: 'tool-result',
      seq: 1,
      callId: 'call-1',
      name: 'write',
      argsRaw: JSON.stringify({ file_path: 'a.txt', content: 'hello' }),
      content: [{ type: 'text', text: 'Created a.txt' }],
    },
  ],
  partial: null,
  runningCalls: [],
}

afterEach(() => {
  document.body.innerHTML = ''
  localStorage.clear()
})

describe('trajectory injector', () => {
  it('never injects a tree switcher chip next to the search box', async () => {
    document.body.innerHTML = `
      <div data-conversation-composer-overlay>
        <div role="toolbar"><input type="search" /></div>
      </div>`
    const dispose = startBranchInjection(
      stubContext(),
      new BranchApi(),
      (key: string) => key,
      () => undefined,
      () => undefined,
    )
    await sleep(150)
    expect(document.querySelector('[data-dsh-branch-tree]')).toBeNull()

    // The official toolbar re-rendering must not resurrect the chip.
    const toolbar = document.querySelector('[role="toolbar"]')
    expect(toolbar).not.toBeNull()
    toolbar!.innerHTML = '<input type="search" />'
    await sleep(150)
    expect(document.querySelector('[data-dsh-branch-tree]')).toBeNull()

    dispose()
  })

  it('shows a tree-free success toast that fades out after ~1s', async () => {
    document.body.innerHTML = `
      <div data-conversation-composer-overlay>
        <div role="toolbar"><input type="search" /></div>
        <table><tbody>
          <tr data-record-index="1"><td>row</td></tr>
        </tbody></table>
      </div>`
    const dispose = startBranchInjection(
      applyContext(writeSnapshot),
      stubApi,
      (key: string) => key,
      () => 's1',
      () => 'C:\\work',
    )

    // The row action cell is attached synchronously; roll back the write.
    const rollback = document.querySelector('button[data-dsh-branch-role="rollback"]')
    expect(rollback).not.toBeNull()
    rollback!.click()
    await sleep(30) // preview resolves, confirm modal renders

    const confirm = [...document.querySelectorAll('button')]
      .find(button => button.textContent === 'modal.confirmRollback')
    expect(confirm).not.toBeUndefined()
    // The confirm modal itself carries no tree wording.
    expect(document.body.textContent).not.toContain('tree.rollbackCreate')
    expect(document.body.textContent).not.toContain('tree.rollbackSwitch')
    expect(document.body.textContent).not.toContain('tree.restoreMain')
    confirm!.click()
    await sleep(30) // apply resolves, success toast shows

    const notice = document.querySelector('[data-dsh-branch-notice]')
    expect(notice).not.toBeNull()
    // Plain apply summary only — no "back to / switched to <tree>" suffix.
    expect(notice!.textContent).toBe('apply.done')
    expect(notice!.textContent).not.toContain('tree.')

    // The toast fades out on its own after ~1s.
    await sleep(1200)
    expect(document.querySelector('[data-dsh-branch-notice]')).toBeNull()

    dispose()
  })

  it('restore modal uses neutral wording after a rollback', async () => {
    document.body.innerHTML = `
      <div data-conversation-composer-overlay>
        <div role="toolbar"><input type="search" /></div>
        <table><tbody>
          <tr data-record-index="1"><td>row</td></tr>
        </tbody></table>
      </div>`
    const dispose = startBranchInjection(
      applyContext(writeSnapshot),
      stubApi,
      (key: string) => key,
      () => 's1',
      () => 'C:\\work',
    )

    // Restore is only available off the main tree — roll back first.
    const rollback = document.querySelector('button[data-dsh-branch-role="rollback"]')
    expect(rollback).not.toBeNull()
    rollback!.click()
    await sleep(30)
    const confirm = [...document.querySelectorAll('button')]
      .find(button => button.textContent === 'modal.confirmRollback')
    expect(confirm).not.toBeUndefined()
    confirm!.click()
    await sleep(30) // rollback applied, current tree is now master1

    const restore = document.querySelector('button[data-dsh-branch-role="restore"]') as HTMLButtonElement
    expect(restore).not.toBeNull()
    expect(restore.disabled).toBe(false)
    restore.click()
    await sleep(30) // preview resolves, restore modal renders

    // Neutral restore wording — no "back to the main tree" phrasing.
    expect(document.body.textContent).toContain('modal.restoreNode')
    expect(document.body.textContent).not.toContain('tree.restoreMain')
    expect(document.body.textContent).not.toContain('master1')

    dispose()
  })
})

