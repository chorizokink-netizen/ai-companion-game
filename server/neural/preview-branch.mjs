/** Serve only the already-built experiment, via HTTPS on the owner's LAN.
 * node server/neural/preview-branch.mjs <private-IPv4> <cert.pem> <key.pem> [port]
 */
import {readFile,access} from 'node:fs/promises';
import {isIPv4} from 'node:net';
import {resolve} from 'node:path';
import {preview} from 'vite';
const [host, certFile, keyFile, portText='4173']=process.argv.slice(2);
const port=Number(portText);
const privateHost=host&&isIPv4(host)&&/^(?:127\.|10\.|172\.(?:1[6-9]|2[0-9]|3[01])\.|192\.168\.)/.test(host);
if(!privateHost||!certFile||!keyFile||!Number.isInteger(port)||port<1024||port>65535){
 console.error('Use a private IPv4 address, trusted TLS certificate and key, and port 1024–65535.');
 process.exit(2);
}
const dist=resolve('dist');
await access(resolve(dist,'index.html'));
const [cert,key]=await Promise.all([readFile(resolve(certFile)),readFile(resolve(keyFile))]);
const server=await preview({configFile:false,root:process.cwd(),base:'./',
 build:{outDir:dist},preview:{host,port,strictPort:true,https:{cert,key},cors:false,
   headers:{'Referrer-Policy':'no-referrer'}}});
server.printUrls();
