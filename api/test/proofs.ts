// Plays `gh attestation verify`: a bundle here is a plain object that says who signed what. The real command is tried in proofs.test.ts.
import { NoProof, type Checker } from '../proofs.ts'

export const fakeProofs: Checker = async (_, bundles, wanted) => {
  const right = (bundles as any[]).find(one => one.type === wanted.type && wanted.signers.includes(one.signer) && (!wanted.repository || one.repository === wanted.repository) && (wanted.number === undefined || one.number === wanted.number) && (!wanted.branch || one.branch === wanted.branch))
  if (!right) throw new NoProof(`There is no ${wanted.type.includes('slsa') ? 'build record' : wanted.type.includes('spdx') ? 'parts list' : 'yes from Porthos'} that counts for this image`)
  return { predicate: right.predicate, signer: right.signer, repository: right.repository, commit: right.commit, branch: right.branch, run: '', trigger: 'push', at: new Date().toISOString() }
}
