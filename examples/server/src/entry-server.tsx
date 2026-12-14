import { renderToStream } from '@bingo/core/server'
import { Quantity } from './Quantity'

const finishes = [
  { id: 'moss', file: 'index.html', name: 'Moss green' },
  { id: 'clay', file: 'clay.html', name: 'Burnt clay' },
  { id: 'ink', file: 'ink.html', name: 'Midnight ink' },
]

type Finish = (typeof finishes)[number]

function Product({ selected, prerender }: { selected: Finish; prerender: boolean }) {
  'use bingo'
  return (
    <>
      <header data-finish={selected.id}>
        <strong>
          <span aria-hidden="true">✳</span> Paper Trail
        </strong>
        <small>Bingo / Server demo</small>
      </header>
      <section class="feature" data-finish={selected.id}>
        <div class="copy">
          <small>01 / The everyday series</small>
          <h1>
            Field Notes<span>.</span>
          </h1>
          <p>
            A pocket notebook for ideas on the move. Lay-flat binding, a linen cover and 160 pages
            of dotted paper.
          </p>
          <strong>
            $18 <span> / A6 notebook</span>
          </strong>
          <nav aria-label="Cover color">
            {finishes.map((finish) => (
              <a
                key={finish.id}
                href={prerender ? './' + finish.file : '/?finish=' + finish.id}
                aria-current={selected === finish ? 'page' : null}
              >
                <i data-finish={finish.id} />
                {finish.name}
              </a>
            ))}
          </nav>
          <a class="jump" href="#estimate">
            Estimate a set <span>↓</span>
          </a>
        </div>
        <div class="art" aria-hidden="true">
          <div class="book">
            <small>Paper Trail</small>
            <b>
              Field
              <br />
              Notes.
            </b>
            <span>✳</span>
          </div>
          <small>{selected.name} / 105 × 148 mm</small>
        </div>
      </section>
    </>
  )
}

function Estimate({ selected }: { selected: Finish }) {
  return (
    <section id="estimate" data-finish={selected.id}>
      <div>
        <small>02 / {selected.name}</small>
        <h2>Build your set</h2>
        <p>
          The server sends this page as HTML. The quantity controls load when they come into view.
        </p>
      </div>
      <div id="quantity">
        <Quantity active={false} />
      </div>
    </section>
  )
}

export function render(query: URLSearchParams, signal?: AbortSignal) {
  const selected = finishes.find((finish) => finish.id === query.get('finish')) ?? finishes[0]
  return sections(selected, false, signal)
}

export const staticPages = finishes.map((finish) => ({
  file: finish.file,
  render: () => sections(finish, true),
}))

function sections(selected: Finish, prerender: boolean, signal?: AbortSignal) {
  return renderToStream(
    [
      () => <Product selected={selected} prerender={prerender} />,
      () => <Estimate selected={selected} />,
    ],
    signal,
  )
}
