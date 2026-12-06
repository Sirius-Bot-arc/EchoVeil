import test from 'node:test'
import assert from 'node:assert/strict'
import {AXES,histogramSuggests,metricsSuggests,spectrumSuggests,statSuggests,waveformSuggests} from './steganalysisText.ts'
import type {AnalyzeResponse,StatTest} from '../api/client'

const d={samples:110250,metrics:{snrDb:41.234,rmse:3.1,nrmse:9.46e-5,identical:false,definitions:''},
 waveform:{diffRms:[0,2,3,0],diffMax:[0,5,-9,0].map(Math.abs),diffMin:[0,-4,-9,0],timeSec:[0.1,0.3,0.5,0.7]},
 spectrum:{summary:{binsMeasured:900,binsTotal:1025,medianRatioDb:0.0012,maxAbsRatioDb:0.8,maxAbsRatioHz:3000,maxAbsRatioSignedDb:0.8,
  bands:[{loHz:0,hiHz:500,bins:10,stegoOverOriginalDb:0,errorOverOriginalDb:-60},{loHz:8000,hiHz:null,bins:50,stegoOverOriginalDb:null,errorOverOriginalDb:null}]}},
 histogram:{totalVariationDistance:0.00065,maxAbsShareDifference:0.0004}} as unknown as AnalyzeResponse
const stat=(o:Partial<StatTest>):StatTest=>({status:'ok',name:'t',alpha:0.05,pValue:1e-11,significant:true,groups:21,coefficientsPerGroup:8,medianLatticeDistanceOriginal:0.247,medianLatticeDistanceStego:0.0036,...o})
const all=()=>[waveformSuggests(d),spectrumSuggests(d),histogramSuggests(d),metricsSuggests(d),statSuggests(stat({})),statSuggests(stat({significant:false,pValue:0.4}))].join(' ').toLowerCase()

test('text reports the measured numbers',()=>{
  assert.match(waveformSuggests(d),/2 of 4 time chunks/);assert.match(waveformSuggests(d),/9 units/)
  assert.match(spectrumSuggests(d),/900 of 1025/);assert.match(spectrumSuggests(d),/3 kHz/);assert.match(spectrumSuggests(d),/0 Hz–500 Hz: -60 dB/)
  assert.match(histogramSuggests(d),/0\.065%/);assert.match(metricsSuggests(d),/41\.2 dB/);assert.match(metricsSuggests(d),/0\.0095%/)})
test('text never overclaims',()=>{for(const w of['undetectable','perfectly hidden','robust','imperceptible','inaudible','secure'])assert.ok(!all().includes(w),w)})
test('identical files and missing data are stated, not zero-filled',()=>{
  assert.match(waveformSuggests({...d,waveform:{...d.waveform,diffRms:[0,0]}} as AnalyzeResponse),/identical/)
  assert.match(metricsSuggests({...d,metrics:{...d.metrics,identical:true,snrDb:null}} as AnalyzeResponse),/undefined/)
  assert.match(metricsSuggests({...d,metrics:{...d.metrics,snrDb:null}} as AnalyzeResponse),/not measured/)
  assert.match(spectrumSuggests({...d,spectrum:{summary:{...d.spectrum.summary,medianRatioDb:null}}} as AnalyzeResponse),/Not measured/)
  assert.match(statSuggests(stat({status:'not_run',reason:'No settings.'})),/^Not measured/);assert.match(statSuggests(stat({status:'not_applicable',reason:'No header.'})),/No header/)})
test('stat text distinguishes significant from not significant and keeps the caveat',()=>{
  assert.match(statSuggests(stat({})),/rejected/);assert.match(statSuggests(stat({})),/not proof/)
  assert.match(statSuggests(stat({significant:false,pValue:0.4})),/not rejected/);assert.match(statSuggests(stat({significant:false,pValue:0.4})),/not evidence/)})
test('axis labels carry units',()=>{assert.match(AXES.freq,/Hz/);assert.match(AXES.ratio,/dB/);assert.match(AXES.time,/seconds/);assert.match(AXES.histY,/%/);assert.match(AXES.psd,/sample²\/Hz/)})
