import { projectsApi } from '../model/projects';

export const {
  load,
  head,
  since,
  apply,
  list,
  create,
  setSize,
  rename,
  duplicate,
  setDeleted,
  purge,
} = projectsApi;
