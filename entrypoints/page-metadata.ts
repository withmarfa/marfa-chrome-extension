import { defineUnlistedScript } from 'wxt/utils/define-unlisted-script';
import { readMetadata } from '../lib/page-values';

export default defineUnlistedScript(() => readMetadata(document, location.href));
