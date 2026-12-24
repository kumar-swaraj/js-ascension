import { api } from '../../../server/index.ts';

export const GET = api.listInvites;
export const POST = api.createInvite;
export const DELETE = api.revokeInvite;
