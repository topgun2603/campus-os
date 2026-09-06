import { TokensService } from '../auth/tokens.service';

/**
 * Prints an Ed25519 keypair for .env.
 *
 * Without one the API generates an ephemeral key at boot, which is fine until
 * a restart signs everyone out mid-development. Production requires these to be
 * set: a generated key would mean each replica issuing tokens the others reject.
 */
async function main(): Promise<void> {
  const { privateKey, publicKey } = await TokensService.generatePem();
  const oneLine = (pem: string): string => pem.trimEnd().replaceAll('\n', '\n');

  process.stdout.write('\n# Add to .env - the private key never leaves the API.\n');
  process.stdout.write(`AUTH_JWT_PRIVATE_KEY="${oneLine(privateKey)}"\n`);
  process.stdout.write(`AUTH_JWT_PUBLIC_KEY="${oneLine(publicKey)}"\n\n`);
}

void main();
