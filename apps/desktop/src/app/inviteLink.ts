import { invitationLink, routerServer } from '@worship-q/protocol';

/**
 * QR codes point to the link router only once the phone apps are in the stores, so nobody
 * gets an extra tap before there is an app to open (native apps plan N15, Rollout).
 */
export const ROUTER_LINKS = false;

export interface InviteLinkFields {
  /** The church or public server's address, as the desktop stores it. */
  server: string;
  workspace: string;
  /** A local workspace's permanent identifier, which the app matches its list entry by (N22). */
  local?: string;
  invite: string;
  /** The coordinator on the venue network, when known. */
  lan: { fingerprint: string; addresses: string[]; port: number } | null;
}

/**
 * The link a phone opens to ask for control: through the router when it is switched on and
 * carries this server, otherwise directly to the server's phone page, as before (N31).
 */
export function inviteLink(fields: InviteLinkFields, useRouter = ROUTER_LINKS): string {
  const { server, workspace, local, invite, lan } = fields;
  const routed = useRouter ? routerServer(server) : null;
  if (routed) {
    return invitationLink({ server: routed, workspace, local, invite, lan: lan ?? undefined });
  }
  // The phone page ignores `l`; the app reads it from the fragment (M3.3).
  let hints = local ? `&l=${encodeURIComponent(local)}` : '';
  if (lan) {
    hints +=
      `&f=${encodeURIComponent(lan.fingerprint)}` +
      `&a=${encodeURIComponent(lan.addresses.join(','))}&p=${lan.port}`;
  }
  return `${server}/remote/?w=${encodeURIComponent(workspace)}#i=${invite}${hints}`;
}

/** What the Remote control dialog's QR code says, and who can use it (native apps M3.3). */
export interface RemoteInvite {
  link: string;
  /**
   * Only the Worship Q app can use it: the server cannot be reached from here, so a phone's
   * browser could not either, and the app reaches this computer on the venue network.
   */
  appOnly: boolean;
}

export interface RemoteInviteFields {
  /** A church workspace, or a local one that may have the public server. */
  kind: 'church' | 'local';
  /** The church or public server and the workspace there, when the workspace has them. */
  server: string | null;
  workspace: string | null;
  /** The server's relay is connected now. */
  online: boolean;
  /** A local workspace's permanent identifier. */
  local: string;
  invite: string;
  lan: InviteLinkFields['lan'];
}

/**
 * The invitation for a phone (N29, M3.3):
 * - a church workspace: its server, workspace and the venue network hints whenever known;
 *   with the server unreachable it still works for the app on the venue network;
 * - a local workspace online: the same, with its permanent identifier;
 * - a local workspace with no relay: the permanent identifier and the hints, through the
 *   router even while router links are switched off (N15), as there is no server to link to.
 * Null when no phone could use one: no server, and nothing known on the venue network.
 */
export function remoteInvite(
  fields: RemoteInviteFields,
  useRouter = ROUTER_LINKS,
): RemoteInvite | null {
  const { kind, server, workspace, online, local, invite } = fields;
  const lan = fields.lan && fields.lan.addresses.length > 0 ? fields.lan : null;
  const withServer = server && workspace ? { server, workspace } : null;
  if (withServer && (online || kind === 'church')) {
    if (!online && !lan) return null;
    return {
      link: inviteLink(
        { ...withServer, local: kind === 'local' ? local : undefined, invite, lan },
        useRouter,
      ),
      appOnly: !online,
    };
  }
  if (kind !== 'local' || !lan) return null;
  return { link: invitationLink({ local, invite, lan }), appOnly: true };
}
