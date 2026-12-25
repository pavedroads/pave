// A few words of OpenRiti's pages, changed before the pages are made. OpenRiti calls an app a project and our organisation a namespace,
// and nobody here says so. Its menu behind the three dots offers to delete an app, and answers everybody with a no: an app ends with `pave app retire`.
// A new version of OpenRiti may say it in another way. Then the build stops here and names the file, and somebody looks again.
import { readFileSync, writeFileSync } from 'node:fs'

const KINDS = [['system: "Project"', 'system: "App"'], ['domain: "Namespace"', 'domain: "Organisation"']]
const CHANGES = {
  'backstage-plugin/dist/extensions/OpenRitiCatalogEntityPageContent.esm.js': [...KINDS, ['extraContextMenuItems: extraMenuItems', 'extraContextMenuItems: []']],
  // The kind of a component is "deployment/paved-answers" there. Our page says "Answers calls".
  'backstage-plugin-react/dist/components/OpenRitiEntityLayout/CompactEntityHeader.esm.js': [['const entityType = entity.spec && "type" in entity.spec ? entity.spec.type : void 0;', 'const entityType = void 0;']],
  'backstage-portal-app/dist/utils/kindUtils.esm.js': KINDS,
  'backstage-portal-app/dist/components/catalog/CatalogCardList.esm.js': [['"Project"', '"App"'], ['"Namespace"', '"Organisation"']],
  'backstage-portal-app/dist/components/catalog/useKindCreateConfig.esm.js': [['"Create Project"', '"Create App"']],
  'backstage-portal-app/dist/components/catalog/CustomPersonalFilters.esm.js': [['let label = "Project"', 'let label = "App"'], ['} projects`', '} apps`'], ['let label = "Namespace"', 'let label = "Organisation"']],
}

for (const [file, changes] of Object.entries(CHANGES)) {
  const path = `/app/node_modules/@openriti/${file}`
  let text = readFileSync(path, 'utf8')
  for (const [theirs, ours] of changes) {
    if (!text.includes(theirs)) throw new Error(`${file} of this version of OpenRiti does not say ${theirs}. Look at its page, and change openriti-words.mjs`)
    text = text.replaceAll(theirs, ours)
  }
  writeFileSync(path, `// Changed for Paved Roads by openriti-words.mjs: words, and one menu.\n${text}`)
}
