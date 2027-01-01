import { passkeysApi } from '../model/passkeys';

export const {
  list,
  startAdd,
  finishAdd,
  remove,
  startConfirm,
  finishConfirm,
} = passkeysApi;
