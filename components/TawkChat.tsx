import Script from 'next/script';

// Keep the bubble clear of the mobile tab / buy bars, and below the age gate (z-90) and mobile menu (z-50).
const tawk = `
var Tawk_API=window.Tawk_API||{}, Tawk_LoadStart=new Date();
Tawk_API.customStyle={zIndex:40,visibility:{desktop:{position:'br',xOffset:24,yOffset:24},mobile:{position:'br',xOffset:16,yOffset:92}}};
(function(){
var s1=document.createElement("script"),s0=document.getElementsByTagName("script")[0];
s1.async=true;
s1.src='https://embed.tawk.to/6b11f96fb942fc3cb5f21976/1k8v3cnke';
s1.charset='UTF-8';
s1.setAttribute('crossorigin','*');
s0.parentNode.insertBefore(s1,s0);
})();`;

/** Tawk.to live chat widget. */
export default function TawkChat() {
  return <Script id="tawk-to" strategy="afterInteractive" dangerouslySetInnerHTML={{ __html: tawk }} />;
}
