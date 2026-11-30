import { describe, expect, it } from 'vitest';
import { liveAtLaunch, liveDeviceId, venueWorkspaceId, workspaceName } from './localWorkspace';

const local = {
  deviceId: null,
  workspaceServerId: null,
  joinedAt: null,
  localDeviceId: 'local-device',
};

describe('a local workspace on the venue network (native apps M3.1)', () => {
  it('is found by its record’s identifier, which the public server cannot change', () => {
    expect(venueWorkspaceId(local, 'record-1')).toBe('record-1');
    const onPublic = { ...local, deviceId: 'public-device', workspaceServerId: 'public-1' };
    expect(venueWorkspaceId(onPublic, 'record-1')).toBe('record-1');
    // The public server forgot it and gave it a new workspace (S4): the same one here.
    expect(venueWorkspaceId({ ...onPublic, workspaceServerId: 'public-2' }, 'record-1')).toBe(
      'record-1',
    );
  });

  it('a church workspace keeps its server’s identifier, shared by its desktops', () => {
    const church = {
      ...local,
      deviceId: 'church-device',
      workspaceServerId: 'church-1',
      joinedAt: '2026-01-01T00:00:00Z',
    };
    expect(venueWorkspaceId(church, 'record-1')).toBe('church-1');
  });

  it('names this computer by the server’s identifier when it has one, else its own', () => {
    expect(liveDeviceId(local)).toBe('local-device');
    expect(liveDeviceId({ ...local, deviceId: 'public-device' })).toBe('public-device');
    expect(liveDeviceId(null)).toBe('');
  });
});

describe('the workspace’s name on phones (M3.7, F)', () => {
  it('is its own for a workspace that never joined a server', () => {
    expect(workspaceName(null, 'Youth')).toBe('Youth');
    expect(workspaceName({ joinedAt: null, workspaceName: null }, 'Youth')).toBe('Youth');
  });

  it('is its current one on the public server, not the one it joined with', () => {
    expect(workspaceName({ joinedAt: null, workspaceName: 'Old' }, 'New')).toBe('New');
    expect(workspaceName({ joinedAt: null, workspaceName: '' }, 'New')).toBe('New');
  });

  it('is the church’s once joined, else its own', () => {
    const joinedAt = '2026-01-01T00:00:00Z';
    expect(workspaceName({ joinedAt, workspaceName: 'Church' }, 'Own')).toBe('Church');
    expect(workspaceName({ joinedAt, workspaceName: '' }, 'Own')).toBe('Own');
  });
});

describe('what runs at launch (native apps M3.2)', () => {
  it('serves the venue network for a local workspace, with or without the public server', () => {
    expect(liveAtLaunch({ joinedAt: null, deviceToken: null }, false)).toBe('local');
    expect(liveAtLaunch({ joinedAt: null, deviceToken: 'public-token' }, false)).toBe('local');
  });

  it('starts a church workspace’s own live link', () => {
    expect(liveAtLaunch({ joinedAt: '2026-01-01T00:00:00Z', deviceToken: 'token' }, false)).toBe(
      'church',
    );
    expect(liveAtLaunch({ joinedAt: '2026-01-01T00:00:00Z', deviceToken: 'token' }, true)).toBe(
      'church',
    );
  });

  it('runs nothing for a local workspace in viewer mode', () => {
    expect(liveAtLaunch({ joinedAt: null, deviceToken: 'public-token' }, true)).toBe('none');
  });
});
