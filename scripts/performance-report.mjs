// Coarse clock ties can have sub-nanosecond floating point residue.
const ms = (value) => (Math.abs(value) < 0.00005 ? '0.0000' : value.toFixed(4))
const shift = (ratio) => {
  const change = (ratio - 1) * 100
  if (Math.abs(change) < 0.05) return '0.0%'
  return (change > 0 ? '+' : '') + change.toFixed(1) + '%'
}

export function performanceReport({ trials, batchSizes, browsers, baseline, current }) {
  const lines = [
    '## Production performance',
    '',
    `${trials} comparison pairs and ${trials} independent baseline control pairs per scenario. Times are milliseconds per operation. Positive changes mean slower execution.`,
    '',
    'A/B values list the baseline first. The paired difference is the median of current minus baseline within each trial. Hits count pairs above both review margins.',
    '',
    'Mixed estimates disagree on whether a change clears the margins or in which direction. Control drift means identical code crossed a margin in both percentage and time. Only A/B regressions fail the timing check.',
  ]
  for (const [engine, { version, summary, control }] of Object.entries(browsers)) {
    lines.push(
      '',
      '### ' + engine + ' ' + version,
      '',
      '| Scenario | Batch | Medians | Median change | Paired difference | Means | Mean change | Slower / tied / faster | Hits | Result |',
      '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |',
    )
    for (const [scene, s] of Object.entries(summary)) {
      const flags = [s.regression ? 'Regression' : 'Pass']
      if (s.mixed) flags.push('Mixed estimates')
      if (control.summary[scene].drift) flags.push('Control drift')
      const [test] = scene.split('-')
      if (baseline[test] === current[test]) flags.push('Identical JS')
      lines.push(
        `| ${scene} | ${batchSizes[scene]} | ${ms(s.baseline)} / ${ms(s.current)} | ${shift(s.ratio)} | ${ms(s.medianDeltaMs)} | ${ms(s.baselineMean)} / ${ms(s.currentMean)} | ${shift(s.meanRatio)} | ${s.slower} / ${s.tied} / ${s.faster} | ${s.hits}/${trials} | ${flags.join(' · ')} |`,
      )
    }
    lines.push(
      '',
      '#### A/A controls',
      '',
      '| Scenario | Copy 1 / copy 2 medians | Median change | Paired difference | Copy 1 / copy 2 means | Mean change | Result |',
      '| --- | ---: | ---: | ---: | ---: | ---: | --- |',
    )
    for (const [scene, s] of Object.entries(control.summary)) {
      lines.push(
        `| ${scene} | ${ms(s.baseline)} / ${ms(s.current)} | ${shift(s.ratio)} | ${ms(s.medianDeltaMs)} | ${ms(s.baselineMean)} / ${ms(s.currentMean)} | ${shift(s.meanRatio)} | ${s.drift ? 'Control drift' : 'Within margins'} |`,
      )
    }
  }
  return lines.join('\n') + '\n'
}
