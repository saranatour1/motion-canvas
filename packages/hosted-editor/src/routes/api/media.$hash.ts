import {createFileRoute} from '@tanstack/react-router';
import {getMedia, putMedia} from '../../server/media';

// Uploaded images, videos, audio and fonts, by the hash of their contents.
export const Route = createFileRoute('/api/media/$hash')({
  server: {
    handlers: {
      GET: ({request, params}) => getMedia(request, params.hash),
      PUT: ({request, params}) => putMedia(request, params.hash),
    },
  },
});
