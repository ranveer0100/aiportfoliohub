/* Behind an ALB the socket address is the balancer's. With trust on, the ALB appends the real client as the LAST X-Forwarded-For entry; earlier entries can be forged by the caller. */
export function clientIp(req: any, trust: boolean): string {
  if (trust) {
    const x = String(req.headers['x-forwarded-for'] || '').split(',').map((v) => v.trim()).filter(Boolean);
    if (x.length) return x[x.length - 1];
  }
  return req.socket.remoteAddress;
}
