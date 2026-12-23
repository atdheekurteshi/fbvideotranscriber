// URL parameters are navigation hints, never proof of payment or cancellation.
export function donationReturn(href:string){
 const url=new URL(href);if(!url.searchParams.has('donation'))return null;
 url.searchParams.delete('donation');url.searchParams.delete('amount');
 return{message:'Payment return received. No payment is confirmed here. Check your payment provider receipt before trying again.',relativeUrl:url.pathname+url.search+url.hash};
}
