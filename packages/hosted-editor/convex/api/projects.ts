import { projectsApi } from '../model/projects';

export const {
  load,
  head,
  apply,
  list,
  create,
  setSize,
  rename,
  duplicate,
  setDeleted,
  purge,
} = projectsApi;
