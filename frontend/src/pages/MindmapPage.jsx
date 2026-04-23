import React, { useState, useEffect, useCallback, useRef } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { RefreshCw, ZoomIn, ZoomOut, Maximize2 } from 'lucide-react'
import * as d3 from 'd3'
import { getMindmap, generateMindmap } from '../utils/api'
import { Card, CardHeader, CardBody, Btn, Spinner, EmptyState, DocSelector, SegmentedControl } from '../components/shared/UI'
import { useDocuments } from '../hooks/useDocuments'

// Hardcoded hex colors (CSS vars do NOT work inside SVG elements)
const COLORS = [
  { fill: '#E1F5EE', stroke: '#1D9E75', text: '#085041' },
  { fill: '#EEEDFE', stroke: '#7F77DD', text: '#3C3489' },
  { fill: '#FAEEDA', stroke: '#EF9F27', text: '#633806' },
  { fill: '#FCEBEB', stroke: '#E24B4A', text: '#791F1F' },
  { fill: '#E6F1FB', stroke: '#378ADD', text: '#042C53' },
  { fill: '#EAF3DE', stroke: '#639922', text: '#173404' },
]

const ROOT_COLOR = { fill: '#1D9E75', stroke: '#085041', text: '#ffffff' }

function truncate(str, n) {
  if (!str) return ''
  return str.length > n ? str.slice(0, n - 1) + '…' : str
}

/* ── D3 Radial mindmap ──────────────────────────────────────────── */
function RadialMindmap({ data, svgRef, containerRef }) {
  useEffect(() => {
    if (!data?.root || !containerRef.current) return
    const W = containerRef.current.offsetWidth || 800
    const H = 600
    const R = Math.min(W, H) * 0.40   // radius of tree

    const svg = d3.select(svgRef.current)
    svg.selectAll('*').remove()
    svg.attr('width', W).attr('height', H).attr('viewBox', `0 0 ${W} ${H}`)

    // Build hierarchy data
    function buildNode(name, type, ci, children) {
      return { name, type, colorIdx: ci, children }
    }

    const root_data = buildNode(data.root, 'root', -1,
      (data.branches || []).map((b, bi) => {
        const ci = bi % COLORS.length
        return buildNode(b.name, 'branch', ci,
          (b.children || []).map(sub => {
            const subName = typeof sub === 'string' ? sub : sub.name
            const leaves  = typeof sub === 'object' ? (sub.children || []) : []
            return buildNode(subName, 'sub', ci,
              [...new Set(leaves)].slice(0, 3).map(leaf =>
                buildNode(typeof leaf === 'string' ? leaf : String(leaf), 'leaf', ci, [])
              )
            )
          })
        )
      })
    )

    const hierarchy = d3.hierarchy(root_data)
    const tree = d3.tree()
      .size([2 * Math.PI, R])
      .separation((a, b) => {
        if (a.depth === 0 || b.depth === 0) return 1
        return (a.parent === b.parent ? 1.2 : 2.0) / a.depth
      })
    tree(hierarchy)

    const g = svg.append('g').attr('transform', `translate(${W / 2},${H / 2})`)

    // Zoom & pan
    const zoom = d3.zoom()
      .scaleExtent([0.2, 4])
      .on('zoom', ev => g.attr('transform',
        `translate(${W/2 + ev.transform.x},${H/2 + ev.transform.y}) scale(${ev.transform.k})`
      ))
    svg.call(zoom).on('dblclick.zoom', null)

    // Expose zoom controls on the SVG element
    svgRef.current._zoomIn  = () => svg.transition().duration(300).call(zoom.scaleBy, 1.4)
    svgRef.current._zoomOut = () => svg.transition().duration(300).call(zoom.scaleBy, 0.7)
    svgRef.current._reset   = () => svg.transition().duration(400).call(zoom.transform, d3.zoomIdentity)

    // Draw links
    g.append('g')
      .attr('fill', 'none')
      .selectAll('path')
      .data(hierarchy.links())
      .join('path')
      .attr('d', d3.linkRadial().angle(d => d.x).radius(d => d.y))
      .attr('stroke', d => {
        const ci = d.target.data.colorIdx
        return ci >= 0 ? COLORS[ci].stroke : '#aaa'
      })
      .attr('stroke-opacity', 0.5)
      .attr('stroke-width', d => d.target.depth === 1 ? 2 : 1)

    // Draw nodes
    hierarchy.descendants().forEach(d => {
      const [px, py] = d3.pointRadial(d.x, d.y)
      const ng = g.append('g')
        .attr('transform', `translate(${px},${py})`)
        .attr('cursor', 'pointer')

      const label = truncate(d.data.name || '', d.depth === 0 ? 30 : d.depth === 1 ? 22 : 18)
      const ci    = d.data.colorIdx
      const color = d.depth === 0 ? ROOT_COLOR : (ci >= 0 ? COLORS[ci] : COLORS[0])

      // Font sizes per depth
      const fs = d.depth === 0 ? 13 : d.depth === 1 ? 10 : d.depth === 2 ? 9 : 8
      const fw = d.depth <= 1 ? '600' : '400'

      // Pill dimensions
      const tw = label.length * fs * 0.60 + 18
      const th = d.depth === 0 ? 28 : d.depth === 1 ? 22 : 17

      ng.append('rect')
        .attr('x', -tw / 2).attr('y', -th / 2)
        .attr('width', tw).attr('height', th)
        .attr('rx', th / 2)
        .attr('fill', color.fill)
        .attr('stroke', color.stroke)
        .attr('stroke-width', d.depth === 0 ? 2.5 : 1)

      ng.append('text')
        .attr('text-anchor', 'middle')
        .attr('dominant-baseline', 'central')
        .attr('font-size', `${fs}px`)
        .attr('font-weight', fw)
        .attr('font-family', 'Syne, sans-serif')
        .attr('fill', color.text)   // hardcoded hex — works in SVG
        .attr('pointer-events', 'none')
        .text(label)

      ng.append('title').text(d.data.name || '')
    })
  }, [data])

  return (
    <div ref={containerRef} style={{ width: '100%', overflow: 'hidden' }}>
      <svg
        ref={svgRef}
        style={{
          width: '100%',
          display: 'block',
          background: '#F8F7F4',
          borderRadius: 10,
          cursor: 'grab',
          minHeight: 600,
        }}
      />
    </div>
  )
}

/* ── HTML tree ───────────────────────────────────────────────────── */
function HTMLTree({ data }) {
  if (!data?.root) return null
  return (
    <div style={{ overflowX: 'auto', padding: '1rem 0.5rem' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '2rem', minWidth: 'max-content' }}>
        {/* Root */}
        <div style={{ display: 'flex', alignItems: 'flex-start', flexShrink: 0 }}>
          <div style={{
            padding: '10px 22px', borderRadius: 28, marginTop: 8,
            background: '#1D9E75', color: '#fff',
            fontFamily: 'Syne, sans-serif', fontSize: 14, fontWeight: 700,
            whiteSpace: 'nowrap', boxShadow: '0 2px 10px rgba(29,158,117,0.2)',
          }}>
            {data.root}
          </div>
          <div style={{ width: 32, height: 1, background: '#ccc', marginTop: 29 }} />
        </div>

        {/* Branches */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {(data.branches || []).map((branch, bi) => {
            const c = COLORS[bi % COLORS.length]
            return (
              <div key={bi} style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                {/* Branch */}
                <div style={{
                  padding: '7px 16px', borderRadius: 18, flexShrink: 0, marginTop: 4,
                  background: c.fill, border: `0.5px solid ${c.stroke}`, color: c.text,
                  fontFamily: 'Syne, sans-serif', fontSize: 12, fontWeight: 600,
                  whiteSpace: 'nowrap', minWidth: 120,
                }}>
                  {branch.name}
                </div>

                {/* Sub-branches */}
                {(branch.children || []).length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {(branch.children || []).map((sub, si) => {
                      const subName = typeof sub === 'string' ? sub : sub.name
                      const leaves  = typeof sub === 'object'
                        ? [...new Set(sub.children || [])].slice(0, 4)
                        : []
                      return (
                        <div key={si} style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                          <div style={{
                            padding: '4px 13px', borderRadius: 12, flexShrink: 0,
                            background: `${c.fill}bb`,
                            border: `0.5px solid ${c.stroke}88`,
                            color: c.text, fontSize: 11,
                            fontFamily: 'Syne, sans-serif', fontWeight: 500,
                            whiteSpace: 'nowrap',
                          }}>
                            {subName}
                          </div>
                          {leaves.map((leaf, li) => (
                            <span key={li} style={{
                              padding: '2px 9px', borderRadius: 8, whiteSpace: 'nowrap',
                              background: '#F1EFE8',
                              border: '0.5px solid #D3D1C7',
                              fontSize: 10, fontFamily: 'Inter, sans-serif',
                              color: '#5F5E5A',
                            }}>
                              {typeof leaf === 'string' ? leaf : String(leaf)}
                            </span>
                          ))}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/* ── Page ────────────────────────────────────────────────────────── */
export default function MindmapPage() {
  const { docId } = useParams()
  const navigate  = useNavigate()
  const { docs }  = useDocuments()
  const doneDocs  = docs.filter(d => d.status === 'done')

  const svgRef       = useRef()
  const containerRef = useRef()

  const [selDoc,  setSelDoc]  = useState(docId || '')
  const [mindmap, setMindmap] = useState(null)
  const [loading, setLoading] = useState(false)
  const [view,    setView]    = useState('tree')

  useEffect(() => { if (docId) setSelDoc(docId) }, [docId])
  useEffect(() => { if (selDoc) load() }, [selDoc])

  const load = useCallback(async (regen = false) => {
    if (!selDoc) return
    setLoading(true)
    try {
      let data
      if (regen) {
        data = await generateMindmap(Number(selDoc), null)
      } else {
        try { data = await getMindmap(Number(selDoc)) }
        catch { data = await generateMindmap(Number(selDoc), null) }
      }
      setMindmap(data.data || data)
    } catch (e) {
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [selDoc])

  const meta = mindmap?.metadata

  return (
    <div>
      {/* Controls */}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: '1rem' }}>
        <DocSelector
          docs={doneDocs}
          value={selDoc}
          onChange={v => { setSelDoc(v); navigate(`/mindmap/${v}`); setMindmap(null) }}
        />
        <SegmentedControl
          options={[{ value: 'tree', label: 'Tree' }, { value: 'radial', label: 'Radial' }]}
          value={view}
          onChange={setView}
        />
        <div style={{ display: 'flex', gap: 4, marginLeft: 'auto' }}>
          {view === 'radial' && (
            <>
              <Btn size="sm" title="Zoom in"  onClick={() => svgRef.current?._zoomIn()}>  <ZoomIn   size={12} /></Btn>
              <Btn size="sm" title="Zoom out" onClick={() => svgRef.current?._zoomOut()}> <ZoomOut  size={12} /></Btn>
              <Btn size="sm" title="Reset"    onClick={() => svgRef.current?._reset()}>   <Maximize2 size={12} /></Btn>
            </>
          )}
          <Btn size="sm" onClick={() => load(true)} disabled={loading || !selDoc}>
            <RefreshCw size={11} /> Regenerate
          </Btn>
        </div>
      </div>

      {!selDoc && (
        <EmptyState icon="🗺️" title="Select a document" subtitle="Choose a document to generate its mindmap" />
      )}
      {loading && (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '3rem' }}>
          <Spinner size={24} />
        </div>
      )}

      {!loading && selDoc && !mindmap && (
        <EmptyState
          title="No mindmap yet"
          action={<Btn variant="primary" onClick={() => load(true)}>Generate Mindmap</Btn>}
        />
      )}

      {!loading && mindmap && (
        <>
          {/* Stats */}
          {meta && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 8, marginBottom: '1rem' }}>
              {[
                ['Branches',   meta.total_branches],
                ['Sub-topics', meta.total_subbranches],
                ['Details',    meta.total_leaves],
              ].map(([l, v]) => (
                <div key={l} style={{
                  background: '#F1EFE9', borderRadius: 8,
                  padding: '0.625rem 1rem', textAlign: 'center',
                }}>
                  <div style={{ fontSize: 20, fontWeight: 500, fontFamily: 'Syne, sans-serif' }}>{v}</div>
                  <div style={{ fontSize: 10, color: '#99998F', textTransform: 'uppercase', letterSpacing: 0.5 }}>{l}</div>
                </div>
              ))}
            </div>
          )}

          <Card style={{ marginBottom: '1rem' }}>
            <CardHeader
              title={`Mindmap — ${mindmap.root}`}
              subtitle={view === 'radial'
                ? 'Drag to pan · Scroll to zoom · Double-click to reset'
                : '3-level hierarchy — Branch → Sub-topic → Detail'}
            />
            <div style={{ padding: '0.5rem' }}>
              {view === 'radial'
                ? <RadialMindmap data={mindmap} svgRef={svgRef} containerRef={containerRef} />
                : <HTMLTree data={mindmap} />
              }
            </div>
          </Card>

          {/* Relationships */}
          {(mindmap.relationships || []).length > 0 && (
            <Card>
              <CardHeader title="Topic relationships" />
              <CardBody style={{ padding: 0 }}>
                {mindmap.relationships.map((r, i) => (
                  <div key={i} style={{
                    display: 'flex', alignItems: 'center', gap: 10,
                    padding: '8px 14px', fontSize: 12,
                    borderBottom: i < mindmap.relationships.length - 1
                      ? '0.5px solid rgba(0,0,0,0.07)' : 'none',
                  }}>
                    <span style={{ fontFamily: 'Syne, sans-serif', fontWeight: 500 }}>{r.from}</span>
                    <span style={{ fontSize: 10, color: '#99998F' }}>— {r.label} →</span>
                    <span style={{ fontFamily: 'Syne, sans-serif', fontWeight: 500 }}>{r.to}</span>
                  </div>
                ))}
              </CardBody>
            </Card>
          )}
        </>
      )}
    </div>
  )
}
