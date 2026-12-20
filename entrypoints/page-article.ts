import { defineUnlistedScript } from 'wxt/utils/define-unlisted-script';
import { readArticle } from '../lib/article';

export default defineUnlistedScript(() => readArticle(document, location.href));
