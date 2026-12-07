export type ReadContext={stage:'browser'|'navigation'|'readback'|'storage';url?:string;expectedPath?:string;headings?:string;blockedStatus?:number;selector?:'heading'|'subject'|'body';verification?:boolean;accessDenied?:boolean};
export function diagnoseRead(context:ReadContext) {
 const {stage,blockedStatus,selector}=context;
 const result=(code:string,message:string)=>({code,message:message+' No notification changes were attempted.'});
 if(blockedStatus===429)return result('rate_limited','Shopify returned HTTP 429. Stop and wait before another attempt.');
 if(context.verification || /connection needs to be verified|captcha|verify (?:you|your)|security check|are you human/i.test(context.headings??''))return result('verification_required','Shopify displayed a connection or human-verification challenge. Complete verification manually in the remote browser.');
 let url:URL|undefined;try {if(context.url)url=new URL(context.url);}catch{}
 if(url?.hostname==='accounts.shopify.com')return result('login_redirect','Shopify redirected the imported session to its sign-in page. The file was imported, but the session was not accepted for this server request. Complete Shopify login on this server.');
 if(context.accessDenied)return result('access_denied','Shopify displayed an access-denied page. Check that the signed-in account has access to this store and notification settings.');
 if(blockedStatus===401 || blockedStatus===403)return result('access_rejected',`A Shopify admin request returned HTTP ${blockedStatus}. Check store access and server-side login before retrying.`);
 if(stage==='browser')return result('browser_startup','Browser startup or saved-state loading failed. Check container resources and the imported session format.');
 if(url && url.origin!=='https://admin.shopify.com')return result('external_redirect','The browser was redirected away from Shopify admin. Check the remote login flow manually.');
 if(url && context.expectedPath && (url.pathname!==context.expectedPath || url.search || url.hash))return result('route_mismatch','Shopify did not remain on the configured notification editor URL. Confirm the store handle, editor path and account access.');
 if(stage==='storage')return result('storage_error','The template was read, but saving its local record failed. Check the Railway volume and disk space.');
 if(selector)return result('selector_unavailable',`The configured ${selector} selector did not become available. The page may not have loaded fully or this store may use different editor controls.`);
 if(stage==='readback')return result('editor_read_failed','The editor could not be read consistently. Its controls or CodeMirror copy handling may differ from the validated store.');
 return result('navigation_or_editor','Navigation or the notification heading check failed. Confirm the configured editor path and exact heading for this store.');
}
