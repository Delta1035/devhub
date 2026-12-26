import { mkdtemp, readdir, rm } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createProjectService, emptyProjectsFile } from '../projects/project-service'
import { cloneRepositoryProject } from './clone-project'

const tempDirs: string[] = []
afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

const setup = async () => {
  const dir = await mkdtemp(join(tmpdir(), 'devhub-clone-'))
  tempDirs.push(dir)
  const parent = join(dir, 'projects')
  const projects = createProjectService({
    store: {
      read: async () => emptyProjectsFile(),
      write: async () => undefined
    },
    platform: 'linux'
  })
  return { dir, parent, projects }
}

describe('cloneRepositoryProject', () => {
  it('keeps the token out of git arguments and passes it through askpass', async () => {
    const { dir, parent, projects } = await setup()
    const bind = vi.fn(async () => undefined)
    const git = {
      run: vi.fn(async (args: string[], options: { env: NodeJS.ProcessEnv }) => {
        expect(options.env.DEVHUB_GIT_TOKEN).toBe('secret-token')
        expect(options.env.GIT_ASKPASS).toContain('repository-git-askpass')
        const { mkdir } = await import('fs/promises')
        await mkdir(args[3]!, { recursive: true })
      })
    }

    const result = await cloneRepositoryProject({
      input: { repositoryId: 'repo-1', parentDirectory: parent, protocol: 'https' },
      token: 'secret-token',
      cloneUrl: 'https://github.com/delta/devhub.git',
      targetName: 'devhub',
      projects,
      dataDir: dir,
      bind,
      git
    })

    expect(git.run.mock.calls[0]?.[0]).toEqual([
      'clone',
      '--',
      'https://github.com/delta/devhub.git',
      expect.stringContaining('.devhub.devhub-')
    ])
    expect(JSON.stringify(git.run.mock.calls[0]?.[0])).not.toContain('secret-token')
    expect(result.localPath).toBe(join(parent, 'devhub'))
    expect(bind).toHaveBeenCalledWith(result.projectId, result.localPath)
    expect((await projects.list()).map((project) => project.path)).toEqual([result.localPath])
  })

  it('clones over SSH without requiring a token or askpass', async () => {
    const { dir, parent, projects } = await setup()
    const bind = vi.fn(async () => undefined)
    const git = {
      run: vi.fn(async (args: string[], options: { env: NodeJS.ProcessEnv }) => {
        expect(options.env.DEVHUB_GIT_TOKEN).toBeUndefined()
        expect(options.env.GIT_ASKPASS).toBeUndefined()
        const { mkdir } = await import('fs/promises')
        await mkdir(args[3]!, { recursive: true })
      })
    }

    const result = await cloneRepositoryProject({
      input: { repositoryId: 'repo-1', parentDirectory: parent, protocol: 'ssh' },
      cloneUrl: 'https://github.com/delta/devhub.git',
      sshCloneUrl: 'git@github.com:delta/devhub.git',
      targetName: 'devhub',
      projects,
      dataDir: dir,
      bind,
      git
    })

    expect(git.run.mock.calls[0]?.[0]).toEqual([
      'clone',
      '--',
      'git@github.com:delta/devhub.git',
      expect.stringContaining('.devhub.devhub-')
    ])
    expect(result.localPath).toBe(join(parent, 'devhub'))
    expect(bind).toHaveBeenCalledWith(result.projectId, result.localPath)
  })

  it('rejects repository names that escape the selected parent directory', async () => {
    const { dir, parent, projects } = await setup()
    await expect(
      cloneRepositoryProject({
        input: { repositoryId: 'repo-1', parentDirectory: parent, protocol: 'https' },
        token: 'secret-token',
        cloneUrl: 'https://github.com/delta/devhub.git',
        targetName: '../escaped',
        projects,
        dataDir: dir,
        bind: vi.fn(async () => undefined),
        git: { run: vi.fn(async () => undefined) }
      })
    ).rejects.toThrow('仓库名称无法作为本地目录名')
  })

  it('removes the temporary clone directory when git fails', async () => {
    const { dir, parent, projects } = await setup()
    await expect(
      cloneRepositoryProject({
        input: { repositoryId: 'repo-1', parentDirectory: parent, protocol: 'ssh' },
        token: 'secret-token',
        cloneUrl: 'https://github.com/delta/devhub.git',
        sshCloneUrl: 'git@github.com:delta/devhub.git',
        targetName: 'devhub',
        projects,
        dataDir: dir,
        bind: vi.fn(async () => undefined),
        git: { run: async () => Promise.reject(new Error('clone failed')) }
      })
    ).rejects.toThrow('克隆仓库失败')
    expect(await readdir(parent)).toEqual([])
  })
})
