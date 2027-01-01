import { syncProjectAssets } from '../utils/projectAssets.js';

const result = syncProjectAssets();
console.log(
  `Synced ${result.srcCount} src/assets image(s) (${result.copiedCount} copied) and ${result.publicCount} public image(s) -> ${result.totalCount} manifest / ${result.registryCount} registry asset(s) (moves: ${result.reconciledMoves.length}, replaced: ${result.replacedInPlace.length}, missing: ${result.missingCount}, ambiguous: ${result.ambiguousCount})`
);
