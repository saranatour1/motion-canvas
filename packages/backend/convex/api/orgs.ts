import { orgsApi } from '../model/orgs';

export const {
  mine,
  get,
  create,
  rename,
  remove,
  resetInvites,
  join,
  setRole,
  removeMember,
  setProject,
  inviteByEmail,
  emailSender,
} = orgsApi;
