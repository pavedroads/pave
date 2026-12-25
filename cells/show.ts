// Shows every object that the cell maker would write for one app that is Latest. It talks to no cluster.
//   REGISTRY=store.pavedroads.internal/pavedroads node show.ts FOLDER APP ENVIRONMENT        FOLDER holds apps/, partners/ and types/
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { parse, stringify } from 'yaml'
import { bind, check, firstState, freeze, placeOf, plates, sharedOf } from './cells.ts'
import { read } from './read.ts'

const [folder, app, environment] = process.argv.slice(2)
const files = (name: string) => (existsSync(`${folder}/${name}`) ? readdirSync(`${folder}/${name}`) : []).filter(file => file.endsWith('.yaml')).map(file => parse(readFileSync(`${folder}/${name}/${file}`, 'utf8')))
const cell = read(`platform-deployments/apps/${app}/${environment}.yaml`, readFileSync(`${folder}/apps/${app}/${environment}.yaml`, 'utf8'))
const shared = sharedOf(files('types'), files('partners'), process.env.REGISTRY ?? 'store.pavedroads.internal/pavedroads', process.env.COPIES)
check(cell, shared)
const place = placeOf(cell), { release, objects } = freeze(cell, shared, place)
const state = { ...firstState(new Date().toISOString()), step: 'latest', open: true, main: release, healthy: [release] }
const all = [...plates(cell, shared, place), ...objects, ...bind(cell, release, state, shared, place)]
console.log(all.map(thing => stringify(thing, { aliasDuplicateObjects: false, lineWidth: 0 })).join('---\n'))
