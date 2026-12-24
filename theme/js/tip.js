/* 赞赏码：点开才加载图片。文章页、页脚和观象问卦共用；没有脚本时链接直接打开图片 */
(() => {
let box;
const make = src => {
  box = document.createElement('dialog');
  box.setAttribute('aria-label', '赞赏码');
  box.style.cssText = 'width:min(360px,calc(100vw - 32px));max-height:calc(100dvh - 32px);margin:auto;padding:0;border:0;border-radius:12px;overflow:auto;background:#fff;color:#17211e;text-align:center;font:15px/1.7 system-ui,"PingFang SC","Microsoft YaHei",sans-serif';
  const img = new Image(1210, 1210);
  img.alt = 'Yanteruo 的微信赞赏码'; img.style.cssText = 'display:block;width:100%;height:auto';
  const tip = document.createElement('p');
  tip.style.cssText = 'margin:0;padding:12px 20px 4px';
  tip.textContent = '用微信扫一扫即可赞赏，金额随意。手机上可以先保存图片，再从微信扫一扫的相册里选取。';
  img.onerror = () => { img.hidden = true; img.style.display = 'none'; tip.textContent = '赞赏码没有加载出来，请刷新页面再试。'; };
  img.src = src;
  const form = document.createElement('form'); form.method = 'dialog';
  const btn = document.createElement('button'); btn.textContent = '关闭';
  btn.style.cssText = 'min-height:44px;padding:0 28px;margin-bottom:8px;border:0;background:none;color:#586861;font:inherit;cursor:pointer';
  form.append(btn); box.append(img, tip, form);
  box.onclick = e => { if (e.target === box) box.close(); };
  document.body.append(box);
};
document.addEventListener('click', e => {
  const a = e.target.closest('a[data-tip]');
  if (!a || e.ctrlKey || e.metaKey || e.shiftKey || !window.HTMLDialogElement) return;
  e.preventDefault();
  if (!box) make(a.href);
  box.showModal();
});
})();
