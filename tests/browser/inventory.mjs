// Source inventory complements the runtime matrix. A declaration is not proof of activation.
import ts from 'typescript'
import { execFileSync } from 'node:child_process'
import { writeFileSync, readFileSync } from 'node:fs'
const [output, revision] = process.argv.slice(2)
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' })
const files = (revision ? git('ls-tree','-r','--name-only',revision) : git('ls-files')).trim().split('\n')
const inventory = {}
for (const file of files) {
  if (!/\.(tsx?|js|css|html|sql|mjs)$/.test(file)) continue
  const source = revision ? git('show',revision+':'+file) : readFileSync(file,'utf8')
  const info = inventory[file] = { lines: source.split('\n').length }
  if (file.endsWith('.css')) {
    info.rules = [...source.matchAll(/([^{}]+)\s*\{/g)].map(m=>m[1].trim())
  }
  if (!/\.(tsx?|js)$/.test(file)) continue
  const tree = ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true)
  const line = node => tree.getLineAndCharacterOfPosition(node.getStart(tree)).line+1
  const collect = (type,node,value) => (info[type] ??= []).push([line(node),value.replace(/\s+/g,' ').trim()])
  function visit(node) {
    if (ts.isFunctionDeclaration(node) && node.name) collect('functions',node,node.name.text)
    if (ts.isVariableDeclaration(node) && node.initializer && ts.isArrowFunction(node.initializer)) collect('functions',node,node.name.getText(tree))
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) collect('elements',node,node.getText(tree))
    if (ts.isJsxText(node) && node.text.trim()) collect('copy',node,node.text)
    if (ts.isConditionalExpression(node) || ts.isIfStatement(node)) collect('conditions',node,(node.condition || node.expression).getText(tree))
    if (ts.isBinaryExpression(node) && node.operatorToken.kind===ts.SyntaxKind.AmpersandAmpersandToken) collect('conditions',node,node.left.getText(tree))
    ts.forEachChild(node,visit)
  }
  visit(tree)
}
writeFileSync(output, JSON.stringify({files, inventory},null,2))
console.log(files.length,'files,',Object.values(inventory).reduce((n,x)=>n+(x.elements?.length||0),0),'JSX elements')
