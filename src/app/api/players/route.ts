import { api } from '../../../server/index.ts';

export const GET = api.listPlayers;
export const POST = api.grantRealm;
export const DELETE = api.revokeRealm;
