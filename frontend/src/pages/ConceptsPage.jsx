import React, { useState, useEffect, useRef, useCallback } from 'react'
import toast from 'react-hot-toast'
import { RefreshCw, ZoomIn, ZoomOut, Maximize2, Info } from 'lucide-react'
import * as d3 from 'd3'
import { generateConceptLinks } from '../utils/api'
import { Card, CardHeader, CardBody, Btn, Spinner, EmptyState, Badge } from '../components/shared/UI'
import { useDocuments } from '../hooks/useDocuments'

// ── Color palette per concept type ────────────────────────────────────
const TYPE_COLORS = {
  concept:    { fill:'#EEEDFE', stroke:'#7F77DD', text:'#3C3489' },
  method:     { fill:'#E1F5EE', stroke:'#1D9E75', text:'#085041' },
  principle:  { fill:'#FAEEDA', stroke:'#EF9F27', text:'#633806' },
  model:      { fill:'#E6F1FB', stroke:'#378ADD', text:'#042C53' },
  definition: { fill:'#EAF3DE', stroke:'#639922', text:'#173404' },
  dataset:    { fill:'#FCEBEB', stroke:'#E24B4A', text:'#791F1F' },
  tool:       { fill:'#F1EFE8', stroke:'#888780', text:'#2C2C2A' },
  acronym:    { fill:'#FBEAF0', stroke:'#D4537E', text:'#4B1528' },
  standard:   { fill:'#E6F1FB', stroke:'#185FA5', text:'#042C53' },
}

function getColor(type) {
  return TYPE_COLORS[type] || TYPE_COLORS.concept
}

// ── Node radius — based on frequency & label length ──────────────────
function nodeRadius(d) {
  const base = Math.max(38, d.label.length * 4.5 + 12)
  const freq = Math.min(1.4, 1 + (d.frequency - 1) * 0.06)  // bigger for frequent terms
  return base * freq
}

// ── Force-directed concept graph ──────────────────────────────────────
function ConceptGraph({ nodes, edges, onNodeClick, selectedNode }) {
  const svgRef  = useRef(null)
  const gRef    = useRef(null)
  const simRef  = useRef(null)
  const zoomRef = useRef(null)

  useEffect(() => {
    if (!nodes.length || !svgRef.current) return

    const container = svgRef.current.parentElement
    const W = Math.max(container?.offsetWidth || 700, 500)
    const H = Math.max(Math.round(W * 0.65), 420)

    const svg = d3.select(svgRef.current)
      .attr('width', W)
      .attr('height', H)
    svg.selectAll('*').remove()

    // ── Arrow marker ────────────────────────────────────────────────
    const defs = svg.append('defs')
    defs.append('marker')
      .attr('id', 'arrowhead')
      .attr('viewBox', '0 -4 10 8')
      .attr('refX', 14).attr('refY', 0)
      .attr('markerWidth', 7).attr('markerHeight', 7)
      .attr('orient', 'auto')
      .append('path')
      .attr('d', 'M0,-4L10,0L0,4')
      .attr('fill', '#C8C6BE')

    const g = svg.append('g')
    gRef.current = g

    // ── Zoom & pan ─────────────────────────────────────────────────
    const zoom = d3.zoom()
      .scaleExtent([0.15, 5])
      .on('zoom', ev => g.attr('transform', ev.transform))
    zoomRef.current = zoom
    svg.call(zoom)

    // Deep-copy nodes so D3 can mutate x/y
    const simNodes = nodes.map(n => ({ ...n }))
    const nodeById = Object.fromEntries(simNodes.map(n => [n.id, n]))
    const simEdges = edges.map(e => ({
      ...e,
      source: nodeById[typeof e.source === 'object' ? e.source.id : e.source],
      target: nodeById[typeof e.target === 'object' ? e.target.id : e.target],
    })).filter(e => e.source && e.target)

    // ── Force simulation ───────────────────────────────────────────
    const sim = d3.forceSimulation(simNodes)
      .force('link', d3.forceLink(simEdges)
        .id(d => d.id)
        .distance(d => {
          // Stronger-linked nodes stay closer
          const w = d.weight || 0.65
          return 180 - w * 90
        })
        .strength(0.4))
      .force('charge', d3.forceManyBody().strength(-350))
      .force('center', d3.forceCenter(W / 2, H / 2))
      .force('collision', d3.forceCollide().radius(d => nodeRadius(d) + 14))
      .force('x', d3.forceX(W / 2).strength(0.04))
      .force('y', d3.forceY(H / 2).strength(0.04))
    simRef.current = sim

    // ── Draw edges ─────────────────────────────────────────────────
    const linkG = g.append('g').attr('class', 'links')
    const link  = linkG.selectAll('line')
      .data(simEdges).enter().append('line')
      .attr('stroke', d => {
        const w = d.weight || 0.65
        return w > 0.88 ? '#1D9E75' : w > 0.80 ? '#7F77DD' : '#D3D1C7'
      })
      .attr('stroke-width', d => Math.max(1, (d.weight || 0.65) * 3))
      .attr('stroke-opacity', 0.65)
      .attr('marker-end', 'url(#arrowhead)')

    // ── Edge relationship labels (only shown on hover) ──────────────
    const edgeLbl = linkG.selectAll('text')
      .data(simEdges).enter().append('text')
      .text(d => d.label || '')
      .attr('font-size', 9)
      .attr('fill', '#9A9A93')
      .attr('font-family', 'DM Mono, monospace')
      .attr('text-anchor', 'middle')
      .attr('pointer-events', 'none')
      .attr('opacity', 0)  // hidden by default — shown on hover

    // ── Draw nodes ─────────────────────────────────────────────────
    const nodeG = g.append('g').attr('class', 'nodes')
    const node  = nodeG.selectAll('g')
      .data(simNodes).enter().append('g')
      .attr('class', 'node')
      .style('cursor', 'pointer')
      .call(d3.drag()
        .on('start', (ev, d) => {
          if (!ev.active) sim.alphaTarget(0.3).restart()
          d.fx = d.x; d.fy = d.y
        })
        .on('drag', (ev, d) => { d.fx = ev.x; d.fy = ev.y })
        .on('end', (ev, d) => {
          if (!ev.active) sim.alphaTarget(0)
          d.fx = null; d.fy = null
        })
      )

    // Node shape: rounded rectangle (more readable than ellipse for long labels)
    node.append('rect')
      .attr('rx', 10).attr('ry', 10)
      .attr('fill',   d => getColor(d.type).fill)
      .attr('stroke', d => getColor(d.type).stroke)
      .attr('stroke-width', d => d.id === selectedNode ? 2.5 : 1)
      .attr('filter', 'drop-shadow(0 2px 4px rgba(0,0,0,0.10))')

    // Node label — always fully visible, wraps if needed
    node.append('text')
      .attr('text-anchor', 'middle')
      .attr('dominant-baseline', 'central')
      .attr('font-family', 'Syne, sans-serif')
      .attr('font-weight', 600)
      .attr('pointer-events', 'none')
      .attr('fill', d => getColor(d.type).text)
      .each(function(d) {
        const el    = d3.select(this)
        const label = d.label
        const maxW  = nodeRadius(d) * 2 - 10
        const fs    = label.length > 18 ? 9 : label.length > 12 ? 10 : 11

        // Word-wrap long labels
        const words = label.split(/\s+/)
        if (words.length === 1 || label.length <= 14) {
          el.text(label).attr('font-size', fs)
        } else {
          // Two lines max
          const mid   = Math.ceil(words.length / 2)
          const line1 = words.slice(0, mid).join(' ')
          const line2 = words.slice(mid).join(' ')
          el.append('tspan').text(line1).attr('x', 0).attr('dy', '-0.6em').attr('font-size', fs)
          el.append('tspan').text(line2).attr('x', 0).attr('dy', '1.3em').attr('font-size', fs)
        }
      })

    // Frequency badge (top-right corner) for high-frequency concepts
    node.filter(d => d.frequency > 2).append('circle')
      .attr('r', 7)
      .attr('fill', d => getColor(d.type).stroke)
    node.filter(d => d.frequency > 2).append('text')
      .text(d => d.frequency)
      .attr('text-anchor', 'middle').attr('dominant-baseline', 'central')
      .attr('font-size', 7).attr('font-family', 'DM Mono').attr('font-weight', 700)
      .attr('fill', '#fff').attr('pointer-events', 'none')

    // Tooltip on hover
    node.append('title')
      .text(d => `${d.label}\nType: ${d.type}\nFrequency: ${d.frequency || 1}`)

    // ── Hover highlight ─────────────────────────────────────────────
    node
      .on('mouseover', function(ev, d) {
        d3.select(this).select('rect')
          .attr('stroke-width', 2.5)
          .attr('filter', 'drop-shadow(0 3px 8px rgba(0,0,0,0.20))')
        link.attr('stroke-opacity', l =>
          l.source.id === d.id || l.target.id === d.id ? 1 : 0.1)
        link.attr('stroke-width', l =>
          l.source.id === d.id || l.target.id === d.id
            ? Math.max(2, (l.weight || 0.65) * 4) : Math.max(1, (l.weight||0.65)*3))
        edgeLbl.attr('opacity', l =>
          l.source.id === d.id || l.target.id === d.id ? 1 : 0)
      })
      .on('mouseout', function(ev, d) {
        d3.select(this).select('rect')
          .attr('stroke-width', d.id === selectedNode ? 2.5 : 1)
          .attr('filter', 'drop-shadow(0 2px 4px rgba(0,0,0,0.10))')
        link.attr('stroke-opacity', 0.65)
        link.attr('stroke-width', l => Math.max(1, (l.weight || 0.65) * 3))
        edgeLbl.attr('opacity', 0)
      })
      .on('click', (ev, d) => onNodeClick && onNodeClick(d))

    // ── Compute rect size after text is rendered ────────────────────
    // We size rects after appending text so they fit the label
    node.each(function(d) {
      const textEl = this.querySelector('text')
      if (!textEl) return
      const bb     = textEl.getBBox()
      const rw     = Math.max(bb.width + 20, nodeRadius(d) * 2)
      const rh     = Math.max(bb.height + 14, 32)
      d._rw = rw; d._rh = rh
      d3.select(this).select('rect')
        .attr('width',  rw)
        .attr('height', rh)
        .attr('x', -rw / 2)
        .attr('y', -rh / 2)
      // Position frequency badge at top-right
      d3.select(this).select('circle').attr('cx', rw / 2 - 4).attr('cy', -rh / 2 + 4)
      d3.select(this).selectAll('text').filter(function() {
        return !this.getAttribute('font-family')?.includes('DM Mono')
      }).attr('y', 0)
      const badgeText = this.querySelectorAll('text')
      if (badgeText.length > 1) {
        const bt = d3.select(badgeText[badgeText.length - 1])
        bt.attr('x', rw / 2 - 4).attr('y', -rh / 2 + 4)
      }
    })

    // ── Tick handler ────────────────────────────────────────────────
    sim.on('tick', () => {
      // Keep nodes inside viewport with padding
      simNodes.forEach(d => {
        const rw = d._rw || nodeRadius(d) * 2
        const rh = d._rh || 36
        d.x = Math.max(rw / 2 + 8, Math.min(W - rw / 2 - 8, d.x || W / 2))
        d.y = Math.max(rh / 2 + 8, Math.min(H - rh / 2 - 8, d.y || H / 2))
      })

      link
        .attr('x1', d => d.source.x).attr('y1', d => d.source.y)
        .attr('x2', d => d.target.x).attr('y2', d => d.target.y)

      edgeLbl
        .attr('x', d => (d.source.x + d.target.x) / 2)
        .attr('y', d => (d.source.y + d.target.y) / 2 - 6)

      node.attr('transform', d => `translate(${d.x},${d.y})`)
    })

    // Expose zoom controls
    svgRef.current._zoomIn  = () => svg.transition().duration(280).call(zoom.scaleBy, 1.4)
    svgRef.current._zoomOut = () => svg.transition().duration(280).call(zoom.scaleBy, 0.72)
    svgRef.current._reset   = () => svg.transition().duration(380).call(zoom.transform, d3.zoomIdentity)
    svgRef.current._fit     = () => {
      const bounds = g.node().getBBox()
      if (!bounds.width || !bounds.height) return
      const scale = Math.min(0.9, Math.min(W / bounds.width, H / bounds.height) * 0.85)
      const tx = W / 2 - scale * (bounds.x + bounds.width / 2)
      const ty = H / 2 - scale * (bounds.y + bounds.height / 2)
      svg.transition().duration(500).call(zoom.transform, d3.zoomIdentity.translate(tx, ty).scale(scale))
    }

    // Auto-fit after sim stabilises
    sim.on('end', () => svgRef.current?._fit?.())

    return () => sim.stop()
  }, [nodes, edges, selectedNode]) // eslint-disable-line

  return (
    <svg
      ref={svgRef}
      style={{
        width: '100%', display: 'block',
        borderRadius: 10,
        background: 'linear-gradient(135deg, #FAFAF8 0%, #F4F3EE 100%)',
        cursor: 'grab',
        minHeight: 400,
      }}
    />
  )
}


// ── Main page ─────────────────────────────────────────────────────────
export default function ConceptsPage() {
  const { docs }  = useDocuments()
  const doneDocs  = docs.filter(d => d.status === 'done')
  const svgRef    = useRef(null)

  const [graphData,    setGraphData]    = useState(null)
  const [loading,      setLoading]      = useState(false)
  const [threshold,    setThreshold]    = useState(0.60)
  const [selDocs,      setSelDocs]      = useState([])
  const [typeFilter,   setTypeFilter]   = useState('all')
  const [selectedNode, setSelectedNode] = useState(null)
  const [nodeInfo,     setNodeInfo]     = useState(null)

  const toggleDoc = id =>
    setSelDocs(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])

  const loadGraph = useCallback(async () => {
    setLoading(true)
    setSelectedNode(null)
    setNodeInfo(null)
    try {
      const ids  = selDocs.length > 0 ? selDocs : null
      const data = await generateConceptLinks(ids, null, threshold)
      setGraphData(data)
    } catch (e) {
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [selDocs, threshold])

  const handleNodeClick = (node) => {
    setSelectedNode(node.id)
    setNodeInfo(node)
  }

  const rawNodes = graphData?.nodes || []
  const rawEdges = graphData?.edges || []

  // Normalize source/target to ids
  const allEdges = rawEdges.map(e => ({
    ...e,
    source: typeof e.source === 'object' ? e.source.id : e.source,
    target: typeof e.target === 'object' ? e.target.id : e.target,
  }))

  const allTypes   = ['all', ...new Set(rawNodes.map(n => n.type)).values()]
  const filtNodes  = typeFilter === 'all' ? rawNodes : rawNodes.filter(n => n.type === typeFilter)
  const filtNodeIds = new Set(filtNodes.map(n => n.id))
  const filtEdges  = allEdges.filter(e => filtNodeIds.has(e.source) && filtNodeIds.has(e.target))

  // Find connections for the selected node
  const nodeConnections = selectedNode != null
    ? allEdges
        .filter(e => e.source === selectedNode || e.target === selectedNode)
        .map(e => {
          const otherId = e.source === selectedNode ? e.target : e.source
          const other   = rawNodes.find(n => n.id === otherId)
          return { node: other, relationship: e.label, similarity: e.weight }
        })
        .filter(c => c.node)
    : []

  const ts = (id) => ({
    padding: '3px 10px', borderRadius: 5, fontSize: 10,
    fontFamily: 'Syne', fontWeight: 600, cursor: 'pointer',
    border: `0.5px solid ${typeFilter === id ? 'var(--accent)' : 'var(--border)'}`,
    background: typeFilter === id ? 'var(--accent-light)' : 'var(--bg2)',
    color: typeFilter === id ? 'var(--accent-dark)' : 'var(--text2)',
  })

  return (
    <div>
      {/* ── Controls ──────────────────────────────────────────────── */}
      <Card style={{ marginBottom: '1rem' }}>
        <CardBody>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-end' }}>

            {/* Document selector */}
            <div style={{ flex: 1, minWidth: 200 }}>
              <div style={{ fontSize: 11, fontFamily: 'Syne', color: 'var(--text3)', marginBottom: 6 }}>
                Select documents <span style={{ color: 'var(--text3)' }}>(leave empty for all)</span>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                {doneDocs.length === 0 && (
                  <span style={{ fontSize: 12, color: 'var(--text3)' }}>No processed documents</span>
                )}
                {doneDocs.map(d => (
                  <button key={d.id} onClick={() => toggleDoc(d.id)} style={{
                    padding: '3px 10px', borderRadius: 6, fontSize: 11, fontFamily: 'Syne', fontWeight: 500,
                    cursor: 'pointer', transition: 'all 0.13s',
                    border: `0.5px solid ${selDocs.includes(d.id) ? 'var(--accent)' : 'var(--border)'}`,
                    background: selDocs.includes(d.id) ? 'var(--accent-light)' : 'var(--bg2)',
                    color: selDocs.includes(d.id) ? 'var(--accent-dark)' : 'var(--text2)',
                    maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  }} title={d.original_name}>
                    {d.original_name.length > 20 ? d.original_name.slice(0, 18) + '…' : d.original_name}
                  </button>
                ))}
              </div>
            </div>

            {/* Threshold slider */}
            <div style={{ minWidth: 160 }}>
              <div style={{ fontSize: 11, fontFamily: 'Syne', color: 'var(--text3)', marginBottom: 4 }}>
                Link strength: <strong>{threshold.toFixed(2)}</strong>
                <span style={{ color: 'var(--text3)', marginLeft: 4, fontSize: 10 }}>
                  {threshold >= 0.80 ? '(tight — fewer links)' : threshold <= 0.55 ? '(loose — more links)' : '(balanced)'}
                </span>
              </div>
              <input type="range" min="0.45" max="0.95" step="0.05"
                value={threshold} onChange={e => setThreshold(parseFloat(e.target.value))}
                style={{ width: '100%' }}
              />
            </div>

            <Btn variant="primary" onClick={loadGraph} disabled={loading || !doneDocs.length}>
              {loading ? <><Spinner size={13} /> Building…</> : <><RefreshCw size={13} /> Build Graph</>}
            </Btn>
          </div>
        </CardBody>
      </Card>

      {/* ── Empty state ────────────────────────────────────────────── */}
      {!graphData && !loading && (
        <EmptyState
          icon="🕸️"
          title="Concept relationship graph"
          subtitle="Visualises how key concepts from your documents are connected semantically. Drag nodes, zoom, and click any node to explore its connections."
          action={<Btn variant="primary" onClick={loadGraph} disabled={!doneDocs.length}>Build Graph</Btn>}
        />
      )}

      {loading && (
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 12, padding: '4rem', color: 'var(--text3)' }}>
          <Spinner size={24} />
          <span style={{ fontSize: 13 }}>Computing semantic embeddings…</span>
        </div>
      )}

      {graphData && !loading && (
        <div style={{ display: 'grid', gridTemplateColumns: nodeInfo ? '1fr 280px' : '1fr', gap: '1rem' }}>

          {/* ── Graph panel ────────────────────────────────────────── */}
          <div>
            {/* Stats bar */}
            <div style={{ display: 'flex', gap: 8, marginBottom: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
              {[
                [`${filtNodes.length} nodes`, 'var(--accent)'],
                [`${filtEdges.length} links`, '#7F77DD'],
                [`threshold ${threshold.toFixed(2)}`, 'var(--text3)'],
              ].map(([txt, col]) => (
                <span key={txt} style={{
                  padding: '3px 10px', borderRadius: 5, fontSize: 11,
                  fontFamily: 'Syne', fontWeight: 600,
                  background: 'var(--bg2)', color: col,
                  border: '0.5px solid var(--border)',
                }}>{txt}</span>
              ))}
              <div style={{ flex: 1 }} />
              {/* Zoom controls */}
              <div style={{ display: 'flex', gap: 4 }}>
                <Btn size="sm" onClick={() => svgRef.current?._zoomIn()}  title="Zoom in" ><ZoomIn  size={12} /></Btn>
                <Btn size="sm" onClick={() => svgRef.current?._zoomOut()} title="Zoom out"><ZoomOut size={12} /></Btn>
                <Btn size="sm" onClick={() => svgRef.current?._reset()}   title="Reset zoom"><Maximize2 size={12} /></Btn>
                <Btn size="sm" onClick={() => svgRef.current?._fit?.()}   title="Fit to screen">Fit</Btn>
              </div>
            </div>

            {/* Type filter pills */}
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: '0.75rem' }}>
              {allTypes.map(t => (
                <button key={t} style={ts(t)} onClick={() => { setTypeFilter(t); setSelectedNode(null); setNodeInfo(null) }}>
                  {t}
                </button>
              ))}
            </div>

            {/* The graph */}
            <Card style={{ marginBottom: '0.75rem' }}>
              <CardHeader
                title="Concept network"
                subtitle="Click a node to explore · Drag to reposition · Scroll to zoom · Hover to highlight connections"
              />
              <CardBody style={{ padding: '0.5rem' }}>
                {filtNodes.length > 0
                  ? <ConceptGraph
                      nodes={filtNodes}
                      edges={filtEdges}
                      onNodeClick={handleNodeClick}
                      selectedNode={selectedNode}
                      ref={svgRef}
                    />
                  : <EmptyState title="No concepts match filter" />
                }
              </CardBody>
            </Card>

            {/* Legend */}
            <Card>
              <CardHeader title="What the colours mean" />
              <CardBody style={{ padding: '0.75rem 1rem' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {Object.entries(TYPE_COLORS).map(([type, c]) => (
                    <div key={type} style={{
                      display: 'flex', alignItems: 'center', gap: 6,
                      padding: '3px 10px', borderRadius: 6,
                      background: c.fill, border: `0.5px solid ${c.stroke}`,
                    }}>
                      <div style={{ width: 7, height: 7, borderRadius: '50%', background: c.stroke }} />
                      <span style={{ fontSize: 10, fontFamily: 'Syne', fontWeight: 600, color: c.text }}>{type}</span>
                    </div>
                  ))}
                </div>
                <div style={{ marginTop: 10, fontSize: 11, color: 'var(--text3)', lineHeight: 1.6 }}>
                  <strong>Node size</strong> = frequency in document.
                  <strong style={{ marginLeft: 6 }}>Line thickness</strong> = similarity strength.
                  <strong style={{ marginLeft: 6 }}>Green lines</strong> = very strong relationship (&gt;88%).
                  <strong style={{ marginLeft: 6 }}>Purple lines</strong> = strong (&gt;80%).
                </div>
              </CardBody>
            </Card>
          </div>

          {/* ── Node detail panel (shown on click) ────────────────── */}
          {nodeInfo && (
            <div>
              <Card style={{ marginBottom: '0.75rem', border: `1px solid ${getColor(nodeInfo.type).stroke}` }}>
                <CardHeader
                  title={nodeInfo.label}
                  subtitle={nodeInfo.type}
                />
                <CardBody>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                    <span style={{
                      padding: '2px 8px', borderRadius: 4, fontSize: 11,
                      background: getColor(nodeInfo.type).fill,
                      color: getColor(nodeInfo.type).text,
                      border: `0.5px solid ${getColor(nodeInfo.type).stroke}`,
                      fontFamily: 'Syne', fontWeight: 600,
                    }}>{nodeInfo.type}</span>
                    <span style={{
                      padding: '2px 8px', borderRadius: 4, fontSize: 11,
                      background: 'var(--bg2)', color: 'var(--text2)',
                      border: '0.5px solid var(--border)',
                      fontFamily: 'Syne', fontWeight: 500,
                    }}>
                      freq: {nodeInfo.frequency || 1}
                    </span>
                  </div>

                  <div style={{ fontSize: 12, fontFamily: 'Syne', fontWeight: 600, color: 'var(--text2)', marginBottom: 6 }}>
                    Connected to {nodeConnections.length} other concept{nodeConnections.length !== 1 ? 's' : ''}:
                  </div>

                  {nodeConnections.length === 0 && (
                    <div style={{ fontSize: 11, color: 'var(--text3)' }}>
                      No direct connections at current threshold. Lower the slider to reveal more links.
                    </div>
                  )}

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    {nodeConnections.slice(0, 12).map((conn, i) => (
                      <div key={i}
                        onClick={() => { setSelectedNode(conn.node.id); setNodeInfo(conn.node) }}
                        style={{
                          padding: '6px 9px', borderRadius: 7, cursor: 'pointer',
                          border: `0.5px solid ${getColor(conn.node.type).stroke}`,
                          background: getColor(conn.node.type).fill,
                          display: 'flex', alignItems: 'center', gap: 7,
                          transition: 'all 0.12s',
                        }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{
                            fontSize: 11, fontFamily: 'Syne', fontWeight: 600,
                            color: getColor(conn.node.type).text,
                            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                          }}>{conn.node.label}</div>
                          <div style={{ fontSize: 10, color: 'var(--text3)' }}>
                            {conn.relationship}
                          </div>
                        </div>
                        <span style={{
                          fontSize: 10, fontFamily: 'DM Mono', fontWeight: 700,
                          color: conn.similarity > 0.88 ? '#085041' : conn.similarity > 0.80 ? '#3C3489' : 'var(--text3)',
                          flexShrink: 0,
                        }}>{Math.round(conn.similarity * 100)}%</span>
                      </div>
                    ))}
                  </div>

                  <button
                    onClick={() => { setSelectedNode(null); setNodeInfo(null) }}
                    style={{
                      marginTop: 10, width: '100%', padding: '6px', borderRadius: 7,
                      border: '0.5px solid var(--border)', background: 'var(--bg2)',
                      fontSize: 11, fontFamily: 'Syne', fontWeight: 500, cursor: 'pointer',
                      color: 'var(--text3)',
                    }}>
                    Clear selection
                  </button>
                </CardBody>
              </Card>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
