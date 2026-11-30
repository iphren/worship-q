/**
 * A workspace with no church server on the venue network (native apps M3.1, M3.2, N22).
 *
 * Its permanent identifier is the workspace record's own, made on this computer when the
 * workspace was created: it never changes, also when the public server forgets the
 * workspace and gives it new identifiers (S4). Phones find it on the venue network by it.
 */

/** The connection fields these helpers read. */
export interface IdentityState {
  deviceId: string | null;
  workspaceServerId: string | null;
  joinedAt: string | null;
  localDeviceId: string | null;
}

/**
 * The workspace's identifier on the venue network: a church workspace's server identifier,
 * which its desktops and phones share, or a local workspace's permanent one.
 */
export function venueWorkspaceId(state: IdentityState | null, recordId: string): string {
  if (state?.joinedAt) return state.workspaceServerId ?? '';
  return recordId;
}

/**
 * The workspace's name: the church's once joined, else its own as it is now, not as it was
 * when the workspace joined the public server. Empty when it has none.
 */
export function workspaceName(
  state: { joinedAt: string | null; workspaceName: string | null } | null,
  recordName: string,
): string {
  return (state?.joinedAt && state.workspaceName) || recordName;
}

/**
 * This computer's identifier in the live link: the server's, when it has one, since the
 * relay names devices by it; else the one made here for a local workspace.
 */
export function liveDeviceId(state: IdentityState | null): string {
  return state?.deviceId || state?.localDeviceId || '';
}

/**
 * What runs at launch (M3.2): a church workspace's live link, a local workspace's (the venue
 * network, with the public server's relay when it has joined one), or nothing in viewer mode
 * for a local workspace, which only presents from its own computer.
 */
export function liveAtLaunch(
  state: Pick<IdentityState, 'joinedAt'> & { deviceToken: string | null },
  isViewer: boolean,
): 'church' | 'local' | 'none' {
  if (state.deviceToken && state.joinedAt) return 'church';
  return isViewer ? 'none' : 'local';
}
