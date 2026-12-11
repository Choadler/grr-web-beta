import {evidenceFile} from '../../_shared/gtEvidence.js'
export const onRequestGet=({env,params})=>evidenceFile(env,params.id,true)
