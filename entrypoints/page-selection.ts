import { defineUnlistedScript } from 'wxt/utils/define-unlisted-script';
import { readSelection } from '../lib/selection';

export default defineUnlistedScript(() => readSelection(document, location.href));
