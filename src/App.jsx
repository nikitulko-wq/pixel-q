
import React, { useEffect, useRef, useState, useCallback } from 'react'
import { Stage, Layer, Rect, Circle, Line, Group, Text, Image } from 'react-konva'
import uzbekBackgroundImg from './uzbek-background.png'

// Функция для получения размеров экрана
function getScreenDimensions() {
  const w = window.innerWidth
  const h = window.innerHeight
  return { w, h }
}

// Начальные размеры экрана
let { w: W, h: H } = getScreenDimensions()
let GROUND_Y = H - 120 + 62 // Земля ниже, чтобы курьер был в середине (сдвинуто на 32px вниз)
const PX = 40, PW = 36, PH = 64 // Курьер левее центра (увеличен в 2 раза)
const GRAVITY = 1500
const JUMP_V = -900
const MAX_FALL = 900
const BASE_SPEED = 190
const LVL2_AT = 40, LVL3_AT = 80
const WIN_SCORE = 30
const BAG_INT = [0.6, 1.0]
const OBS_INT = [0.8, 2.2] // Минимальное и максимальное время между препятствиями
const OBSTACLE_TYPES = ['cone', 'barrier', 'boxes', 'cat', 'dog']

function clamp(v,mi,ma){ return Math.max(mi, Math.min(ma, v)) }
function lerp(a,b,t){ return a + (b-a)*t }

export default function App(){
  const stageRef = useRef(null)
  const [showStartScreen, setShowStartScreen] = useState(true)
  const [running, setRunning] = useState(false)
  const [paused, setPaused] = useState(false)
  const [won, setWon] = useState(false)
  const [debug, setDebug] = useState(false)
  
  // Состояние для размеров экрана
  const [screenDimensions, setScreenDimensions] = useState(getScreenDimensions())
  
  // Состояние для эффекта урона (мигание)
  const [isDamaged, setIsDamaged] = useState(false)
  const damageTimer = useRef(0)
  
  // Дебаунсинг для предотвращения двойных событий в мобильном режиме
  const lastTapTime = useRef(0)

  const scoreRef = useRef(0)
  const livesRef = useRef(3)

  const wantJump = useRef(false)
  const holding = useRef(false)

  const initialGROUND_Y = screenDimensions.h - 120 + 62
  const p = useRef({ y: initialGROUND_Y - PH, vy: 0, onGround: true, coyote: 0, buf: 0, hold: 0 })
  const legPhase = useRef(0)

  const obstacles = useRef([])
  const bags = useRef([])
  const tObs = useRef(0), tBag = useRef(0)
  const bg = useRef(0)
  const lastObstacles = useRef([])

  // State for visual elements
  const [playerY, setPlayerY] = useState(initialGROUND_Y - PH)
  const [backgroundOffset, setBackgroundOffset] = useState(0)
  const [gameObstacles, setGameObstacles] = useState([])
  const [gameBags, setGameBags] = useState([])
  const [score, setScore] = useState(0)
  const [lives, setLives] = useState(3)
  const [backgroundImage, setBackgroundImage] = useState(null)

  // Загружаем фоновое изображение
  useEffect(() => {
    const img = new window.Image();
    img.onload = () => {
      setBackgroundImage(img);
    };
    img.src = uzbekBackgroundImg;
  }, []);

  // Обработчик изменения размеров окна
  useEffect(() => {
    function handleResize() {
      const newDimensions = getScreenDimensions()
      setScreenDimensions(newDimensions)
      
      // Обновляем глобальные переменные
      W = newDimensions.w
      H = newDimensions.h
      GROUND_Y = H - 120 + 62
    }

    window.addEventListener('resize', handleResize)
    handleResize() // Вызываем сразу для инициализации

    return () => window.removeEventListener('resize', handleResize)
  }, [])


  // Стабильный обработчик тапов
  const handleCanvasTap = useCallback((e) => {
    // Дебаунсинг: игнорируем события, происходящие слишком быстро друг за другом
    const now = performance.now()
    if(now - lastTapTime.current < 150) { // 150ms дебаунс для надежности
      return
    }
    lastTapTime.current = now
    
    // Предотвращаем всплытие события
    if(e) {
      e.preventDefault()
      e.stopPropagation()
    }
    
    // Только прыжок во время игры
    if(running && !paused && !showStartScreen) {
      wantJump.current=true; 
      holding.current=true 
    }
  }, [running, paused, showStartScreen])

  useEffect(()=>{
    const down=(e)=>{ 
      if(e.code==='Space'||e.code==='ArrowUp'){ 
        if(showStartScreen) {
          start()
          e.preventDefault()
          return
        }
        if(running && !paused) {
          wantJump.current=true; holding.current=true; e.preventDefault() 
        }
      } 
    }
    const up=(e)=>{ 
      if(e.code==='Space'||e.code==='ArrowUp'){ 
        if(running && !paused) {
          holding.current=false 
        }
      } 
    }
    window.addEventListener('keydown', down); window.addEventListener('keyup', up)
    
    const tapEnd=()=>{ holding.current=false }
    
    if(stageRef.current) {
      const stageNode = stageRef.current.getStage()
      const container = stageNode.container()
      container.addEventListener('mousedown', handleCanvasTap)
      container.addEventListener('touchstart', handleCanvasTap, {passive:false})
    }
    window.addEventListener('mouseup', tapEnd)
    window.addEventListener('touchend', tapEnd)
    
    return ()=>{
      window.removeEventListener('keydown', down); window.removeEventListener('keyup', up)
      window.removeEventListener('mouseup', tapEnd); window.removeEventListener('touchend', tapEnd)
      if(stageRef.current) {
        const stageNode = stageRef.current.getStage()
        const container = stageNode.container()
        container.removeEventListener('mousedown', handleCanvasTap)
        container.removeEventListener('touchstart', handleCanvasTap)
      }
    }
  },[showStartScreen, running, paused, handleCanvasTap])

  useEffect(()=>{
    let raf, last = performance.now()
    function loop(now){
      const dt = Math.min(0.033, (now-last)/1000); last=now
      if(running && !paused){ 
        update(dt)
        // Update visual state for Konva
        setPlayerY(p.current.y)
        setBackgroundOffset(bg.current)
        setGameObstacles([...obstacles.current])
        setGameBags([...bags.current])
        setScore(scoreRef.current)
        setLives(livesRef.current)
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop); return ()=>cancelAnimationFrame(raf)
  },[running, paused])

  function start(){
    scoreRef.current = 0
    livesRef.current = 3
    const currentGROUND_Y = screenDimensions.h - 120 + 62
    p.current = { y: currentGROUND_Y - PH, vy: 0, onGround: true, coyote: 0, buf: 0, hold: 0 }
    obstacles.current = []; bags.current = []; tObs.current = 0; tBag.current = 0; bg.current = 0
    lastObstacles.current = []
    legPhase.current = 0
    
    // Сбрасываем состояние урона
    damageTimer.current = 0
    setIsDamaged(false)
    
    // Сбрасываем таймер тапов
    lastTapTime.current = 0
    
    setWon(false)
    setShowStartScreen(false)
    setRunning(true)
  }
  function end(){
    setRunning(false); setPaused(false)
    setShowStartScreen(true)
  }
  
  function win(){
    setRunning(false); setPaused(false)
    setWon(true)
  }

  function level(){ return scoreRef.current>=LVL3_AT?3:(scoreRef.current>=LVL2_AT?2:1) }
  function maxHoleWidth(speed){
    const t = (2*Math.abs(JUMP_V)/GRAVITY) + 0.12
    return Math.min(120, speed * t * 0.75)
  }

  function spawnObstacle(speed){
    // Проверяем, нет ли препятствий слишком близко
    const lastObstacle = obstacles.current[obstacles.current.length - 1]
    const minDistance = 150 + Math.random() * 100 // Минимальное расстояние 150-250 пикселей
    
    if(lastObstacle && (lastObstacle.x + lastObstacle.w) > (screenDimensions.w + 40 - minDistance)) {
      return // Не спавним, если слишком близко
    }
    
    // Псевдослучайный выбор препятствия (не повторяем последние 2)
    let availableTypes = OBSTACLE_TYPES.filter(type => !lastObstacles.current.includes(type))
    if(availableTypes.length === 0) availableTypes = [...OBSTACLE_TYPES]
    
    const obstacleType = availableTypes[Math.floor(Math.random() * availableTypes.length)]
    
    // Обновляем историю последних препятствий
    lastObstacles.current.push(obstacleType)
    if(lastObstacles.current.length > 2) lastObstacles.current.shift()
    
    // Добавляем небольшой случайный сдвиг позиции
    const randomOffset = Math.random() * 60 - 30 // От -30 до +30 пикселей
    let obstacle = { x: screenDimensions.w + 40 + randomOffset, type: obstacleType }
    
    const currentGROUND_Y = screenDimensions.h - 120 + 62
    switch(obstacleType) {
      case 'hole':
        const w = Math.max(80, Math.min(maxHoleWidth(speed) * 2, 200))
        obstacle = { ...obstacle, y: currentGROUND_Y, w, h: 999 }
        break
      case 'cone':
        obstacle = { ...obstacle, y: currentGROUND_Y - 80, w: 64, h: 80 }
        break
      case 'barrier':
        obstacle = { ...obstacle, y: currentGROUND_Y - 96, w: 128, h: 96 }
        break
      case 'boxes':
        obstacle = { ...obstacle, y: currentGROUND_Y - 112, w: 96, h: 112 }
        break
      case 'cat':
        obstacle = { ...obstacle, y: currentGROUND_Y - 64, w: 80, h: 64 }
        break
      case 'dog':
        obstacle = { ...obstacle, y: currentGROUND_Y - 72, w: 96, h: 72 }
        break
    }
    
    obstacles.current.push(obstacle)
  }
  function spawnBag(){
    const w = 28, h = 28
    const currentGROUND_Y = screenDimensions.h - 120 + 62
    const airborne = Math.random() < 0.5
    const y = airborne ? (currentGROUND_Y - PH - 18 - Math.random()*32) : (currentGROUND_Y - h)
    const fruitTypes = ['banana', 'orange', 'apple', 'cherry']
    const fruitType = fruitTypes[Math.floor(Math.random() * fruitTypes.length)]
    bags.current.push({ x: screenDimensions.w+40, y, w, h, type: fruitType })
  }

  function update(dt){

    const speed = BASE_SPEED + Math.min(140, scoreRef.current*1.8)
    bg.current = (bg.current + speed*dt*0.35) % screenDimensions.w
    legPhase.current = (legPhase.current + dt*10) % (Math.PI*2)

    // Обновляем таймер урона
    if(damageTimer.current > 0) {
      damageTimer.current -= dt
      if(damageTimer.current <= 0) {
        setIsDamaged(false)
      }
    }

    tObs.current -= dt; tBag.current -= dt
    if(tObs.current <= 0){ 
      // Более случайное расстояние с учётом сложности
      const baseInterval = lerp(OBS_INT[0], OBS_INT[1], Math.random())
      const difficultyMultiplier = (1.0 - Math.min(0.6, scoreRef.current/180))
      const randomVariation = 0.7 + Math.random() * 0.6 // От 0.7 до 1.3
      tObs.current = baseInterval * difficultyMultiplier * randomVariation
      spawnObstacle(speed)
    }
    if(tBag.current <= 0){ 
      tBag.current = lerp(BAG_INT[0], BAG_INT[1], Math.random()) * (1.0 - Math.min(0.35, scoreRef.current/260))
      spawnBag() 
    }

    p.current.coyote = Math.max(0, p.current.onGround ? 0.12 : p.current.coyote - dt)
    p.current.buf    = Math.max(0, p.current.buf - dt)
    if(wantJump.current){ p.current.buf = 0.15; wantJump.current=false }
    if((p.current.onGround || p.current.coyote>0) && p.current.buf>0){
      p.current.vy = JUMP_V; p.current.onGround = false; p.current.buf = 0; p.current.hold = 0.16
    } else if(!p.current.onGround && p.current.vy < 0){
      if(!holding.current || p.current.hold <= 0){
        p.current.vy = Math.min(p.current.vy + 900*dt, p.current.vy)
      } else {
        p.current.hold -= dt
      }
    }

    const currentGROUND_Y = screenDimensions.h - 120 + 62
    p.current.vy = clamp(p.current.vy + GRAVITY*dt, -999, MAX_FALL)
    p.current.y += p.current.vy * dt
    if(p.current.y >= currentGROUND_Y - PH){ p.current.y = currentGROUND_Y - PH; p.current.vy = 0; p.current.onGround = true } else p.current.onGround = false

    for(let i=obstacles.current.length-1;i>=0;i--){
      const o = obstacles.current[i]; o.x -= speed*dt
      if(o.x + o.w < -40) obstacles.current.splice(i,1)
    }
    for(let i=bags.current.length-1;i>=0;i--){
      const b = bags.current[i]; b.x -= speed*dt
      if(b.x + b.w < -40) bags.current.splice(i,1)
    }

    const px = PX - PW/2, py = p.current.y
    for(let i=obstacles.current.length-1;i>=0;i--){
      const o = obstacles.current[i]
      if(overlap(px,py,PW,PH, o.x,o.y,o.w,o.h)){
        livesRef.current = Math.max(0, livesRef.current - 1)
        obstacles.current.splice(i,1)
        
        // Активируем эффект мигания на 1 секунду
        damageTimer.current = 1.0
        setIsDamaged(true)
        
        if(livesRef.current<=0) end()
      }
    }
    for(let i=bags.current.length-1;i>=0;i--){
      const b = bags.current[i]
      const pad = 6
      if(overlap(px,py,PW,PH, b.x-pad,b.y-pad,b.w+pad*2,b.h+pad*2)){
        scoreRef.current += 1
        bags.current.splice(i,1)
        
        // Проверяем победу
        if(scoreRef.current >= WIN_SCORE) {
          win()
        }
      }
    }
  }

  function overlap(ax,ay,aw,ah,bx,by,bw,bh){ return ax<bx+bw && ax+aw>bx && ay<by+bh && ay+ah>by }

  // Konva rendering components
  function renderBackground() {
    const currentW = screenDimensions.w
    const currentH = screenDimensions.h
    if (!backgroundImage) {
      // Fallback while image is loading
      const lv = level()
      const gTop = lv===1?'#f0f0f0':(lv===2?'#e0e0e0':'#f6f6f6')
      const gBot = lv===1?'#a9a9a9':(lv===2?'#7a7a7a':'#909090')
      
      return (
        <Rect width={currentW} height={currentH} fillLinearGradientStartPoint={{x:0, y:0}} fillLinearGradientEndPoint={{x:0, y:currentH}} fillLinearGradientColorStops={[0, gTop, 1, gBot]} />
      )
    }

    // Получаем размеры изображения для правильного тайлинга
    const imgWidth = backgroundImage.width
    const imgHeight = backgroundImage.height
    
    // Масштабируем изображение под высоту экрана
    const scale = currentH / imgHeight
    const scaledWidth = imgWidth * scale
    const scaledHeight = currentH
    
    // Вычисляем смещение для параллакса (медленнее движения игрока)
    const offsetX = -(backgroundOffset * 0.3) % scaledWidth
    
    // Количество тайлов для покрытия экрана с запасом
    const tilesNeeded = Math.ceil((currentW + Math.abs(offsetX)) / scaledWidth) + 1
    
    const tiles = []
    
    for (let i = 0; i < tilesNeeded; i++) {
      const tileX = offsetX + i * scaledWidth
      
      tiles.push(
        <Image
          key={`bg-tile-${i}`}
          image={backgroundImage}
          x={tileX}
          y={0}
          width={scaledWidth}
          height={scaledHeight}
          opacity={0.96}
        />
      )
    }
    
    // Добавляем коричневую землю под линией пола
    const currentGROUND_Y = currentH - 120 + 62
    tiles.push(
      <Rect key="ground-fill" x={0} y={currentGROUND_Y} width={currentW} height={currentH - currentGROUND_Y} fill="#8b4513" />
    )
    
    // Добавляем границу земли поверх изображения
    tiles.push(
      <Rect key="ground-border" x={0} y={currentGROUND_Y} width={currentW} height={5} fill="#654321" />
    )
    
    return <>{tiles}</>
  }

  function renderCity() {
    const currentW = screenDimensions.w
    const currentH = screenDimensions.h
    const currentGROUND_Y = currentH - 120 + 62
    
    const buildings = []
    const base = currentGROUND_Y
    
    // Задний слой - смешанные здания
    const off1 = (backgroundOffset * 0.25) % currentW
    for(let x = -off1; x < currentW + 150; x += 150) {
      const bx = Math.round(x + 15), by = base - 70 - 35
      const timeBasedIndex = Math.floor((x + backgroundOffset * 0.25) / 4000) // Очень-очень редко
      const isUzbek = timeBasedIndex % 50 === 0 // Каждый 50-й элемент узбекский (раз в ~2 минуты!)
      const buildingVariant = Math.floor((x * 7 + timeBasedIndex * 3) % 5) // Больше разнообразия
      
      buildings.push(
        <Group key={`back-${x}`}>
          {isUzbek ? renderMosqueWithMinaret(bx, by) : renderBuildingSilhouette(bx, by, buildingVariant)}
        </Group>
      )
    }
    
    // Средний слой - только деревья
    const off2 = (backgroundOffset * 0.35) % currentW
    for(let x = -off2; x < currentW + 90; x += 90) {
      const bx = Math.round(x + 10), by = base - 60 - 25
      const treeVariant = Math.floor((x * 11 + backgroundOffset * 2) % 4) // Более случайные деревья
      
      buildings.push(
        <Group key={`mid-${x}`}>
          {renderPixelTree(bx, by, treeVariant)}
        </Group>
      )
    }
    
    // Передний слой - смешанные объекты
    const off3 = (backgroundOffset * 0.5) % currentW
    for(let x = -off3; x < currentW + 60; x += 60) {
      const bx = Math.round(x + 5), by = base - 40 - 15
      const timeBasedIndex = Math.floor((x + backgroundOffset * 0.5) / 2000)
      const isUzbek = timeBasedIndex % 60 === 0 // Очень редко узбекские дома
      const objType = Math.floor((x * 13 + timeBasedIndex * 7) % 8) // Более случайное распределение
      
      let element
      if (isUzbek) {
        element = renderTraditionalHouse(bx, by)
      } else if (objType === 0) {
        element = renderPixelTree(bx, by, 0) // Маленькое дерево
      } else if (objType === 1) {
        element = renderPixelBush(bx, by + 20, 'small')
      } else if (objType === 2) {
        element = renderPixelTree(bx, by, 1) // Среднее дерево
      } else if (objType === 3) {
        element = renderPixelHouse(bx, by, Math.floor((x/60) % 2)) // Разные варианты домов
      } else if (objType === 4) {
        element = renderPixelBush(bx, by + 15, 'large')
      } else if (objType === 5) {
        element = renderPixelTree(bx, by, 2) // Большое дерево
      } else if (objType === 6) {
        element = renderPixelLight(bx, by)
      } else {
        element = renderPixelTree(bx, by, 3) // Кустарник
      }
      
      buildings.push(
        <Group key={`front-${x}`}>
          {element}
        </Group>
      )
    }
    
    // Линия горизонта
    buildings.push(<Rect key="horizon-line" x={0} y={base - 25} width={currentW} height={1} fill="#9aa0a6" />)
    
    return buildings
  }

  // Пиксельные силуэты для фона
  function renderBuildingSilhouette(x, y, variant) {
    const shadowColor = "#8a8a8a"
    const heights = [35, 50, 30, 45, 40] // Больше вариантов высот
    const widths = [25, 30, 20, 35, 28] // Больше вариантов ширин
    const h = heights[Math.floor(variant % 5)] || 40
    const w = widths[Math.floor(variant % 5)] || 30
    
    return (
      <Group>
        <Rect x={x} y={y+60-h} width={w} height={h} fill={shadowColor} />
        {/* Разные детали для разнообразия */}
        {variant % 5 === 0 && <Rect x={x+w/2-2} y={y+60-h-6} width={4} height={6} fill={shadowColor} />}
        {variant % 5 === 1 && <Rect x={x-2} y={y+60-h-4} width={w+4} height={4} fill={shadowColor} />}
        {variant % 5 === 2 && <Rect x={x+w-4} y={y+60-h-8} width={3} height={8} fill={shadowColor} />}
        {variant % 5 === 3 && <Rect x={x+2} y={y+60-h-3} width={w-4} height={3} fill={shadowColor} />}
        {variant % 5 === 4 && <Rect x={x+w/2-1} y={y+60-h-10} width={2} height={10} fill={shadowColor} />}
      </Group>
    )
  }

  // Объединенная мечеть с минаретом
  function renderMosqueWithMinaret(x, y) {
    const shadowColor = "#7a7a7a"
    return (
      <Group>
        {/* Основное здание мечети */}
        <Rect x={x} y={y+25} width={45} height={25} fill={shadowColor} />
        {/* Центральный купол */}
        <Circle x={x+22} y={y+20} radius={8} fill={shadowColor} />
        {/* Боковые купола */}
        <Circle x={x+12} y={y+28} radius={4} fill={shadowColor} />
        <Circle x={x+33} y={y+28} radius={4} fill={shadowColor} />
        {/* Минарет рядом с мечетью */}
        <Rect x={x+50} y={y+10} width={4} height={30} fill={shadowColor} />
        <Circle x={x+52} y={y+8} radius={3} fill={shadowColor} />
        {/* Полумесяц */}
        <Rect x={x+51} y={y+5} width={2} height={3} fill={shadowColor} />
      </Group>
    )
  }

  function renderPixelTree(x, y, variant) {
    const treeColor = "#4a5d23"
    const trunkColor = "#5d4037"
    
    switch(Math.floor(variant)) {
      case 0: // Маленькое дерево
        return (
          <Group>
            <Rect x={x+8} y={y+25} width={3} height={12} fill={trunkColor} />
            {/* Пиксельная крона */}
            <Rect x={x+5} y={y+20} width={9} height={2} fill={treeColor} />
            <Rect x={x+3} y={y+18} width={13} height={2} fill={treeColor} />
            <Rect x={x+4} y={y+16} width={11} height={2} fill={treeColor} />
            <Rect x={x+6} y={y+14} width={7} height={2} fill={treeColor} />
          </Group>
        )
      case 1: // Среднее дерево
        return (
          <Group>
            <Rect x={x+10} y={y+20} width={4} height={18} fill={trunkColor} />
            {/* Пиксельная крона */}
            <Rect x={x+6} y={y+16} width={12} height={2} fill={treeColor} />
            <Rect x={x+4} y={y+14} width={16} height={2} fill={treeColor} />
            <Rect x={x+5} y={y+12} width={14} height={2} fill={treeColor} />
            <Rect x={x+7} y={y+10} width={10} height={2} fill={treeColor} />
            <Rect x={x+9} y={y+8} width={6} height={2} fill={treeColor} />
          </Group>
        )
      case 2: // Большое дерево
        return (
          <Group>
            <Rect x={x+12} y={y+15} width={5} height={22} fill={trunkColor} />
            {/* Пиксельная крона */}
            <Rect x={x+7} y={y+12} width={15} height={2} fill={treeColor} />
            <Rect x={x+5} y={y+10} width={19} height={2} fill={treeColor} />
            <Rect x={x+4} y={y+8} width={21} height={2} fill={treeColor} />
            <Rect x={x+6} y={y+6} width={17} height={2} fill={treeColor} />
            <Rect x={x+8} y={y+4} width={13} height={2} fill={treeColor} />
            <Rect x={x+10} y={y+2} width={9} height={2} fill={treeColor} />
          </Group>
        )
      default: // Кустарник
        return (
          <Group>
            <Rect x={x+4} y={y+30} width={12} height={2} fill={treeColor} />
            <Rect x={x+2} y={y+28} width={16} height={2} fill={treeColor} />
            <Rect x={x+3} y={y+26} width={14} height={2} fill={treeColor} />
            <Rect x={x+5} y={y+24} width={10} height={2} fill={treeColor} />
          </Group>
        )
    }
  }

  function renderPixelBush(x, y, size) {
    const bushColor = "#2d5a2d"
    const w = size === 'large' ? 16 : 10
    const h = size === 'large' ? 8 : 6
    
    return (
      <Group>
        <Rect x={x} y={y+h} width={w} height={2} fill={bushColor} />
        <Rect x={x-1} y={y+h-2} width={w+2} height={2} fill={bushColor} />
        <Rect x={x} y={y+h-4} width={w} height={2} fill={bushColor} />
        {size === 'large' && <Rect x={x+2} y={y+h-6} width={w-4} height={2} fill={bushColor} />}
      </Group>
    )
  }

  function renderPixelHouse(x, y, variant) {
    const houseColor = "#8b4513"
    const roofColor = "#654321"
    
    if(variant === 0) {
      return (
        <Group>
          <Rect x={x} y={y+15} width={20} height={15} fill={houseColor} />
          <Rect x={x-2} y={y+10} width={24} height={5} fill={roofColor} />
          <Rect x={x+8} y={y+22} width={4} height={8} fill="#4a4a4a" />
          <Rect x={x+4} y={y+18} width={3} height={3} fill="#fbbf24" />
          <Rect x={x+13} y={y+18} width={3} height={3} fill="#fbbf24" />
        </Group>
      )
    } else {
      return (
        <Group>
          <Rect x={x} y={y+12} width={25} height={18} fill={houseColor} />
          <Rect x={x-3} y={y+8} width={31} height={4} fill={roofColor} />
          <Rect x={x+10} y={y+20} width={5} height={10} fill="#4a4a4a" />
          <Rect x={x+5} y={y+16} width={4} height={4} fill="#fbbf24" />
          <Rect x={x+16} y={y+16} width={4} height={4} fill="#fbbf24" />
        </Group>
      )
    }
  }

  function renderPixelLight(x, y) {
    return (
      <Group>
        <Rect x={x+8} y={y+10} width={2} height={20} fill="#6b7280" />
        <Rect x={x+7} y={y+28} width={4} height={2} fill="#4b5563" />
        <Rect x={x+6} y={y+8} width={6} height={3} fill="#fbbf24" />
      </Group>
    )
  }

  // Упрощенные силуэты для заднего фона
  function renderMosqueSilhouette(x, y) {
    const shadowColor = "#7a7a7a" // Темный силуэт
    return (
      <Group>
        {/* Простое основание */}
        <Rect x={x} y={y+25} width={40} height={25} fill={shadowColor} />
        {/* Центральный купол - простой */}
        <Circle x={x+20} y={y+20} radius={10} fill={shadowColor} />
        {/* Боковые купола - маленькие */}
        <Circle x={x+10} y={y+28} radius={5} fill={shadowColor} />
        <Circle x={x+30} y={y+28} radius={5} fill={shadowColor} />
        {/* Простой минарет */}
        <Rect x={x+35} y={y+10} width={4} height={25} fill={shadowColor} />
        <Circle x={x+37} y={y+8} radius={3} fill={shadowColor} />
      </Group>
    )
  }

  function renderMinaretSilhouette(x, y) {
    const shadowColor = "#8a8a8a" // Чуть светлее для среднего плана
    return (
      <Group>
        {/* Простая башня */}
        <Rect x={x+6} y={y+20} width={6} height={30} fill={shadowColor} />
        {/* Верх */}
        <Circle x={x+9} y={y+18} radius={4} fill={shadowColor} />
        {/* Полумесяц - простой */}
        <Rect x={x+8} y={y+14} width={2} height={4} fill={shadowColor} />
      </Group>
    )
  }

  // Функция для отрисовки мечети
  function renderMosque(x, y) {
    return (
      <Group>
        {/* Основное здание */}
        <Rect x={x} y={y+20} width={60} height={40} fill="#d4a574" />
        <Rect x={x+2} y={y+22} width={56} height={36} fill="#e8c49c" />
        
        {/* Центральный купол */}
        <Circle x={x+30} y={y+15} radius={15} fill="#4a90e2" />
        <Circle x={x+30} y={y+15} radius={12} fill="#5ba3f5" />
        <Rect x={x+29} y={y+2} width={2} height={8} fill="#ffd700" />
        <Circle x={x+30} y={y+2} radius={2} fill="#ffd700" />
        
        {/* Боковые купола */}
        <Circle x={x+15} y={y+25} radius={8} fill="#4a90e2" />
        <Circle x={x+45} y={y+25} radius={8} fill="#4a90e2" />
        
        {/* Арочные входы */}
        <Rect x={x+25} y={y+35} width={10} height={15} fill="#2c3e50" />
        <Circle x={x+30} y={y+35} radius={5} fill="#2c3e50" />
        
        {/* Узорные элементы */}
        <Rect x={x+10} y={y+30} width={2} height={2} fill="#e74c3c" />
        <Rect x={x+48} y={y+30} width={2} height={2} fill="#e74c3c" />
        <Rect x={x+20} y={y+45} width={2} height={2} fill="#e74c3c" />
        <Rect x={x+38} y={y+45} width={2} height={2} fill="#e74c3c" />
      </Group>
    )
  }

  // Функция для отрисовки минарета
  function renderMinaret(x, y) {
    return (
      <Group>
        {/* Основание минарета */}
        <Rect x={x+8} y={y+40} width={12} height={40} fill="#d4a574" />
        <Rect x={x+9} y={y+41} width={10} height={38} fill="#e8c49c" />
        
        {/* Узорные кольца */}
        <Rect x={x+8} y={y+50} width={12} height={2} fill="#4a90e2" />
        <Rect x={x+8} y={y+60} width={12} height={2} fill="#4a90e2" />
        <Rect x={x+8} y={y+70} width={12} height={2} fill="#4a90e2" />
        
        {/* Верхняя часть */}
        <Rect x={x+9} y={y+30} width={10} height={10} fill="#4a90e2" />
        <Circle x={x+14} y={y+25} radius={6} fill="#5ba3f5" />
        
        {/* Полумесяц */}
        <Circle x={x+14} y={y+20} radius={3} fill="#ffd700" />
        <Circle x={x+15} y={y+20} radius={2} fill="transparent" stroke="#ffd700" strokeWidth={1} />
      </Group>
    )
  }

  // Функция для отрисовки традиционного дома
  function renderTraditionalHouse(x, y) {
    return (
      <Group>
        {/* Основа дома */}
        <Rect x={x} y={y+15} width={30} height={25} fill="#d4a574" />
        <Rect x={x+1} y={y+16} width={28} height={23} fill="#e8c49c" />
        
        {/* Плоская крыша с парапетом */}
        <Rect x={x-2} y={y+12} width={34} height={3} fill="#b8860b" />
        <Rect x={x-1} y={y+13} width={32} height={1} fill="#daa520" />
        
        {/* Арочный вход */}
        <Rect x={x+12} y={y+25} width={6} height={10} fill="#2c3e50" />
        <Circle x={x+15} y={y+25} radius={3} fill="#2c3e50" />
        
        {/* Окна */}
        <Rect x={x+5} y={y+20} width={4} height={4} fill="#34495e" />
        <Rect x={x+21} y={y+20} width={4} height={4} fill="#34495e" />
        
        {/* Узорные элементы */}
        <Rect x={x+8} y={y+18} width={1} height={1} fill="#e74c3c" />
        <Rect x={x+21} y={y+18} width={1} height={1} fill="#e74c3c" />
        <Rect x={x+14} y={y+35} width={2} height={1} fill="#e74c3c" />
      </Group>
    )
  }

  function renderPlayer() {
    const px = PX - PW/2, py = Math.round(playerY)
    const isOnGround = p.current.onGround
    const swing = isOnGround ? Math.sin(legPhase.current) * 3 : 0 // Ноги не двигаются в прыжке
    
    return (
      <Group scaleX={4} scaleY={4}>
        {renderPixelCourier(px/4, py/4, swing, isDamaged)}
      </Group>
    )
  }

  function renderPixelCourier(x, y, swing, isDamaged = false) {
    // Цвета для обычного состояния и состояния урона
    const skinColor = isDamaged ? "#ff6b6b" : "#fdbcb4"
    const backpackColor = isDamaged ? "#ff4444" : "#22c55e"
    const backpackDark = isDamaged ? "#cc3333" : "#16a34a"
    const backpackDarker = isDamaged ? "#aa2222" : "#15803d"
    
    return (
      <Group>
        {/* Термо-рюкзак (зелёный/красный при уроне) - за спиной */}
        <Rect x={x-2} y={y+6} width={8} height={8} fill={backpackColor} />
        <Rect x={x-2} y={y+5} width={8} height={1} fill={backpackDark} />
        <Rect x={x+5} y={y+6} width={1} height={8} fill={backpackDarker} />
        <Rect x={x-2} y={y+13} width={8} height={1} fill={backpackDarker} />
        {/* Клапан рюкзака */}
        <Rect x={x+1} y={y+4} width={2} height={2} fill={backpackDark} />
        
        {/* Голова (кожа) */}
        <Rect x={x+2} y={y} width={6} height={6} fill={skinColor} />
        <Rect x={x+1} y={y+1} width={8} height={4} fill={skinColor} />
        
        {/* Волосы/кепка */}
        <Rect x={x+2} y={y-1} width={6} height={2} fill="#8b4513" />
        <Rect x={x+1} y={y} width={2} height={1} fill="#8b4513" />
        <Rect x={x+7} y={y} width={2} height={1} fill="#8b4513" />
        
        {/* Глаза */}
        <Rect x={x+3} y={y+2} width={1} height={1} fill="#000" />
        <Rect x={x+6} y={y+2} width={1} height={1} fill="#000" />
        
        {/* Нос */}
        <Rect x={x+5} y={y+3} width={1} height={1} fill="#f4a261" />
        
        {/* Рот */}
        <Rect x={x+4} y={y+4} width={2} height={1} fill="#000" />
        
        {/* Тело (форма курьера) */}
        <Rect x={x+3} y={y+6} width={4} height={8} fill="#3b82f6" />
        <Rect x={x+2} y={y+7} width={6} height={6} fill="#3b82f6" />
        
        {/* Логотип/полоска на форме */}
        <Rect x={x+4} y={y+8} width={2} height={1} fill="#fff" />
        <Rect x={x+3} y={y+10} width={4} height={1} fill="#fff" />
        
        {/* Руки */}
        <Rect x={x+1} y={y+8} width={2} height={4} fill={skinColor} />
        <Rect x={x+7} y={y+8} width={2} height={4} fill={skinColor} />
        
        {/* Кисти рук */}
        <Rect x={x+1} y={y+12} width={2} height={2} fill={skinColor} />
        <Rect x={x+7} y={y+12} width={2} height={2} fill={skinColor} />
        
        {/* Ноги (штаны) */}
        <Rect x={x+3} y={y+14} width={2} height={4} fill="#1f2937" />
        <Rect x={x+5} y={y+14} width={2} height={4} fill="#1f2937" />
        
        {/* Ступни/обувь */}
        <Rect x={x+2 + swing} y={y+18} width={3} height={2} fill="#000" />
        <Rect x={x+5 - swing} y={y+18} width={3} height={2} fill="#000" />
        
        {/* Подошва */}
        <Rect x={x+2 + swing} y={y+19} width={3} height={1} fill="#4b5563" />
        <Rect x={x+5 - swing} y={y+19} width={3} height={1} fill="#4b5563" />
        
        {/* Детали рюкзака (застёжки) */}
        <Rect x={x-1} y={y+8} width={1} height={1} fill="#15803d" />
        <Rect x={x-1} y={y+11} width={1} height={1} fill="#15803d" />
        
        {/* Ремни рюкзака */}
        <Rect x={x+1} y={y+6} width={1} height={2} fill="#16a34a" />
        <Rect x={x+8} y={y+6} width={1} height={2} fill="#16a34a" />
      </Group>
    )
  }

  function renderObstacles() {
    return gameObstacles.map((o, i) => {
      const x = Math.round(o.x), y = Math.round(o.y)
      
      switch(o.type) {
        case 'hole':
          const currentGROUND_Y = screenDimensions.h - 120 + 62
          return (
            <Group key={`obs-${i}`}>
              <Rect x={x} y={currentGROUND_Y} width={Math.round(o.w)} height={screenDimensions.h-currentGROUND_Y} fill="#111" />
              {/* Лужа */}
              <Rect x={x+8} y={currentGROUND_Y+4} width={Math.round(o.w)-16} height={12} fill="#4a90e2" />
              <Rect x={x+12} y={currentGROUND_Y+8} width={Math.round(o.w)-24} height={4} fill="#6bb6ff" />
            </Group>
          )
          
        case 'cone':
          return (
            <Group key={`obs-${i}`} scaleX={4} scaleY={4}>
              {renderConeIcon(x/4, y/4)}
            </Group>
          )
          
        case 'barrier':
          return (
            <Group key={`obs-${i}`} scaleX={4} scaleY={4}>
              {renderBarrierIcon(x/4, y/4)}
            </Group>
          )
          
        case 'boxes':
          return (
            <Group key={`obs-${i}`} scaleX={4} scaleY={4}>
              {renderBoxesIcon(x/4, y/4)}
            </Group>
          )
          
        case 'cat':
          return (
            <Group key={`obs-${i}`} scaleX={4} scaleY={4}>
              {renderCatIcon(x/4, y/4)}
            </Group>
          )
          
        case 'dog':
          return (
            <Group key={`obs-${i}`} scaleX={4} scaleY={4}>
              {renderDogIcon(x/4, y/4)}
            </Group>
          )
          
        default:
          return null
      }
    })
  }

  function renderBags() {
    return gameBags.map((b, i) => {
      const x = Math.round(b.x)
      const y = Math.round(b.y)
      
      return (
        <Group key={`bag-${i}`} scaleX={6} scaleY={4}>
          {b.type === 'banana' && renderBananaIcon(x/4, y/4 - 14)}
          {b.type === 'orange' && renderOrangeIcon(x/4, y/4 - 12)}
          {b.type === 'apple' && renderAppleIcon(x/4, y/4 - 14)}
          {b.type === 'cherry' && renderCherryIcon(x/4, y/4 - 12)}
        </Group>
      )
    })
  }

  // Pixel art icons
  function renderPackageIcon() {
    return (
      <Group>
        {/* Package/bag icon 16x16 */}
        <Rect x={0} y={2} width={16} height={12} fill="#8b7355" />
        <Rect x={2} y={0} width={12} height={2} fill="#d4af37" />
        <Rect x={1} y={3} width={14} height={1} fill="#a0865c" />
        <Rect x={6} y={0} width={4} height={2} fill="#b8860b" />
        <Rect x={2} y={4} width={12} height={8} fill="#deb887" />
        <Rect x={4} y={6} width={8} height={4} fill="#f5deb3" />
        <Rect x={0} y={2} width={1} height={12} fill="#654321" />
        <Rect x={15} y={2} width={1} height={12} fill="#654321" />
        <Rect x={0} y={13} width={16} height={1} fill="#654321" />
      </Group>
    )
  }

  function renderHeartIcon() {
    return (
      <Group>
        {/* Heart icon 16x16 */}
        <Rect x={3} y={2} width={3} height={2} fill="#e74c3c" />
        <Rect x={10} y={2} width={3} height={2} fill="#e74c3c" />
        <Rect x={2} y={4} width={5} height={1} fill="#e74c3c" />
        <Rect x={9} y={4} width={5} height={1} fill="#e74c3c" />
        <Rect x={1} y={5} width={7} height={1} fill="#e74c3c" />
        <Rect x={8} y={5} width={7} height={1} fill="#e74c3c" />
        <Rect x={2} y={6} width={12} height={1} fill="#e74c3c" />
        <Rect x={3} y={7} width={10} height={1} fill="#e74c3c" />
        <Rect x={4} y={8} width={8} height={1} fill="#e74c3c" />
        <Rect x={5} y={9} width={6} height={1} fill="#e74c3c" />
        <Rect x={6} y={10} width={4} height={1} fill="#e74c3c" />
        <Rect x={7} y={11} width={2} height={1} fill="#e74c3c" />
        {/* Shadow/outline */}
        <Rect x={4} y={3} width={1} height={1} fill="#c0392b" />
        <Rect x={11} y={3} width={1} height={1} fill="#c0392b" />
      </Group>
    )
  }

  function renderTrophyIcon() {
    return (
      <Group>
        {/* Trophy icon 16x16 */}
        <Rect x={6} y={1} width={4} height={2} fill="#ffd700" />
        <Rect x={5} y={3} width={6} height={6} fill="#ffd700" />
        <Rect x={4} y={4} width={8} height={4} fill="#ffed4e" />
        <Rect x={6} y={9} width={4} height={2} fill="#cd853f" />
        <Rect x={5} y={11} width={6} height={1} fill="#8b4513" />
        <Rect x={4} y={12} width={8} height={2} fill="#654321" />
        {/* Trophy details */}
        <Rect x={7} y={5} width={2} height={2} fill="#fff" />
        <Rect x={3} y={5} width={1} height={2} fill="#ffd700" />
        <Rect x={12} y={5} width={1} height={2} fill="#ffd700" />
        <Rect x={2} y={6} width={1} height={1} fill="#ffd700" />
        <Rect x={13} y={6} width={1} height={1} fill="#ffd700" />
        {/* Outline */}
        <Rect x={5} y={2} width={6} height={1} fill="#daa520" />
        <Rect x={4} y={8} width={8} height={1} fill="#daa520" />
      </Group>
    )
  }

  // Obstacle icons
  function renderConeIcon(x, y) {
    return (
      <Group>
        {/* Дорожный конус */}
        <Rect x={x+6} y={y+16} width={4} height={4} fill="#2c3e50" />
        <Rect x={x+4} y={y+12} width={8} height={4} fill="#e74c3c" />
        <Rect x={x+5} y={y+8} width={6} height={4} fill="#f39c12" />
        <Rect x={x+6} y={y+4} width={4} height={4} fill="#e74c3c" />
        <Rect x={x+7} y={y} width={2} height={4} fill="#f39c12" />
        {/* Полосы */}
        <Rect x={x+4} y={y+14} width={8} height={1} fill="#fff" />
        <Rect x={x+5} y={y+10} width={6} height={1} fill="#fff" />
        <Rect x={x+6} y={y+6} width={4} height={1} fill="#fff" />
      </Group>
    )
  }

  function renderBarrierIcon(x, y) {
    return (
      <Group>
        {/* Автомобильный шлагбаум */}
        <Rect x={x} y={y+20} width={4} height={4} fill="#7f8c8d" />
        <Rect x={x+2} y={y+4} width={2} height={16} fill="#95a5a6" />
        <Rect x={x+4} y={y+10} width={24} height={4} fill="#e74c3c" />
        <Rect x={x+28} y={y+10} width={4} height={4} fill="#f39c12" />
        {/* Полосы на шлагбауме */}
        <Rect x={x+8} y={y+11} width={4} height={2} fill="#fff" />
        <Rect x={x+16} y={y+11} width={4} height={2} fill="#fff" />
        <Rect x={x+24} y={y+11} width={4} height={2} fill="#fff" />
      </Group>
    )
  }

  function renderBoxesIcon(x, y) {
    return (
      <Group>
        {/* Коробки и мусорные баки */}
        {/* Коробка 1 */}
        <Rect x={x} y={y+16} width={10} height={12} fill="#8b7355" />
        <Rect x={x+1} y={y+17} width={8} height={10} fill="#deb887" />
        <Line points={[x+3, y+22, x+7, y+22]} stroke="#654321" strokeWidth={1} />
        
        {/* Мусорный бак */}
        <Rect x={x+12} y={y+8} width={8} height={20} fill="#34495e" />
        <Rect x={x+13} y={y+9} width={6} height={18} fill="#2c3e50" />
        <Rect x={x+12} y={y+6} width={8} height={2} fill="#7f8c8d" />
        <Circle x={x+16} y={y+16} radius={1} fill="#95a5a6" />
        
        {/* Коробка 2 (меньше) */}
        <Rect x={x+2} y={y+8} width={6} height={8} fill="#d4af37" />
        <Rect x={x+3} y={y+9} width={4} height={6} fill="#f1c40f" />
      </Group>
    )
  }

  function renderCatIcon(x, y) {
    return (
      <Group>
        {/* Кошка */}
        <Rect x={x+6} y={y+8} width={8} height={8} fill="#2c3e50" />
        <Rect x={x+4} y={y+10} width={4} height={6} fill="#2c3e50" />
        <Rect x={x+12} y={y+10} width={4} height={6} fill="#2c3e50" />
        <Rect x={x+8} y={y+6} width={4} height={4} fill="#2c3e50" />
        <Rect x={x+7} y={y+4} width={2} height={2} fill="#2c3e50" />
        <Rect x={x+11} y={y+4} width={2} height={2} fill="#2c3e50" />
        {/* Глаза */}
        <Rect x={x+9} y={y+7} width={1} height={1} fill="#f39c12" />
        <Rect x={x+11} y={y+7} width={1} height={1} fill="#f39c12" />
        {/* Хвост */}
        <Rect x={x+14} y={y+6} width={2} height={6} fill="#2c3e50" />
        <Rect x={x+16} y={y+4} width={2} height={4} fill="#2c3e50" />
      </Group>
    )
  }

  function renderDogIcon(x, y) {
    return (
      <Group>
        {/* Тело собаки - серое */}
        <Rect x={x+6} y={y+8} width={12} height={10} fill="#9ca3af" />
        <Rect x={x+7} y={y+9} width={10} height={8} fill="#d1d5db" />
        
        {/* Голова */}
        <Rect x={x+18} y={y+6} width={6} height={6} fill="#9ca3af" />
        <Rect x={x+19} y={y+7} width={4} height={4} fill="#d1d5db" />
        
        {/* Уши - висячие */}
        <Rect x={x+17} y={y+4} width={2} height={4} fill="#6b7280" />
        <Rect x={x+23} y={y+4} width={2} height={4} fill="#6b7280" />
        <Rect x={x+18} y={y+5} width={1} height={2} fill="#9ca3af" />
        <Rect x={x+23} y={y+5} width={1} height={2} fill="#9ca3af" />
        
        {/* Лапы */}
        <Rect x={x+2} y={y+14} width={4} height={4} fill="#9ca3af" />
        <Rect x={x+6} y={y+14} width={4} height={4} fill="#9ca3af" />
        <Rect x={x+14} y={y+14} width={4} height={4} fill="#9ca3af" />
        <Rect x={x+18} y={y+14} width={4} height={4} fill="#9ca3af" />
        
        {/* Подушечки лап */}
        <Rect x={x+3} y={y+16} width={2} height={2} fill="#4b5563" />
        <Rect x={x+7} y={y+16} width={2} height={2} fill="#4b5563" />
        <Rect x={x+15} y={y+16} width={2} height={2} fill="#4b5563" />
        <Rect x={x+19} y={y+16} width={2} height={2} fill="#4b5563" />
        
        {/* Хвост */}
        <Rect x={x+2} y={y+10} width={4} height={2} fill="#9ca3af" />
        <Rect x={x+1} y={y+8} width={3} height={2} fill="#9ca3af" />
        <Rect x={x+3} y={y+11} width={2} height={1} fill="#d1d5db" />
        
        {/* Глаза */}
        <Rect x={x+19} y={y+8} width={1} height={1} fill="#000" />
        <Rect x={x+22} y={y+8} width={1} height={1} fill="#000" />
        
        {/* Нос */}
        <Rect x={x+20} y={y+10} width={2} height={1} fill="#000" />
        
        {/* Рот */}
        <Rect x={x+19} y={y+11} width={1} height={1} fill="#000" />
        <Rect x={x+22} y={y+11} width={1} height={1} fill="#000" />
        
        {/* Пятна на шерсти */}
        <Rect x={x+8} y={y+10} width={2} height={2} fill="#6b7280" />
        <Rect x={x+15} y={y+11} width={2} height={2} fill="#6b7280" />
        <Rect x={x+20} y={y+7} width={1} height={1} fill="#6b7280" />
      </Group>
    )
  }

  // Pixel art fruit icons
  function renderBananaIcon(x, y) {
    return (
      <Group>
        {/* Банан - изогнутая форма */}
        <Rect x={x+2} y={y} width={2} height={2} fill="#8b4513" />
        <Rect x={x+1} y={y+2} width={4} height={2} fill="#ffd700" />
        <Rect x={x} y={y+4} width={6} height={2} fill="#ffed4a" />
        <Rect x={x+1} y={y+6} width={6} height={2} fill="#ffd700" />
        <Rect x={x+2} y={y+8} width={6} height={2} fill="#ffed4a" />
        <Rect x={x+3} y={y+10} width={5} height={2} fill="#ffd700" />
        <Rect x={x+4} y={y+12} width={3} height={2} fill="#f1c40f" />
        {/* Блики */}
        <Rect x={x+2} y={y+4} width={1} height={1} fill="#fff" />
        <Rect x={x+4} y={y+8} width={1} height={1} fill="#fff" />
      </Group>
    )
  }

  function renderOrangeIcon(x, y) {
    return (
      <Group>
        {/* Мандарин/апельсин - круглая форма */}
        <Rect x={x+3} y={y+1} width={8} height={2} fill="#ff6b35" />
        <Rect x={x+1} y={y+3} width={12} height={2} fill="#ff8c42" />
        <Rect x={x} y={y+5} width={14} height={2} fill="#ff6b35" />
        <Rect x={x+1} y={y+7} width={12} height={2} fill="#ff8c42" />
        <Rect x={x+2} y={y+9} width={10} height={2} fill="#ff6b35" />
        <Rect x={x+4} y={y+11} width={6} height={2} fill="#e55a2b" />
        {/* Стебелёк */}
        <Rect x={x+6} y={y} width={2} height={1} fill="#2d5a2d" />
        {/* Блики */}
        <Rect x={x+3} y={y+3} width={2} height={1} fill="#ffb366" />
        <Rect x={x+8} y={y+6} width={1} height={1} fill="#ffb366" />
      </Group>
    )
  }

  function renderAppleIcon(x, y) {
    return (
      <Group>
        {/* Яблоко - форма с выемкой сверху */}
        <Rect x={x+5} y={y} width={2} height={1} fill="#8b4513" />
        <Rect x={x+6} y={y+1} width={2} height={1} fill="#2d5a2d" />
        <Rect x={x+2} y={y+2} width={4} height={2} fill="#dc2626" />
        <Rect x={x+8} y={y+2} width={4} height={2} fill="#dc2626" />
        <Rect x={x+1} y={y+4} width={12} height={2} fill="#ef4444" />
        <Rect x={x} y={y+6} width={14} height={2} fill="#dc2626" />
        <Rect x={x+1} y={y+8} width={12} height={2} fill="#ef4444" />
        <Rect x={x+2} y={y+10} width={10} height={2} fill="#dc2626" />
        <Rect x={x+4} y={y+12} width={6} height={2} fill="#b91c1c" />
        {/* Блики */}
        <Rect x={x+3} y={y+4} width={2} height={1} fill="#f87171" />
        <Rect x={x+9} y={y+7} width={1} height={1} fill="#f87171" />
      </Group>
    )
  }

  function renderCherryIcon(x, y) {
    return (
      <Group>
        {/* Вишня - две ягодки */}
        {/* Стебельки */}
        <Rect x={x+5} y={y} width={1} height={3} fill="#2d5a2d" />
        <Rect x={x+8} y={y} width={1} height={4} fill="#2d5a2d" />
        {/* Левая ягодка */}
        <Rect x={x+2} y={y+3} width={6} height={2} fill="#dc2626" />
        <Rect x={x+1} y={y+5} width={8} height={2} fill="#ef4444" />
        <Rect x={x+2} y={y+7} width={6} height={2} fill="#dc2626" />
        <Rect x={x+3} y={y+9} width={4} height={2} fill="#b91c1c" />
        {/* Правая ягодка */}
        <Rect x={x+7} y={y+4} width={6} height={2} fill="#dc2626" />
        <Rect x={x+6} y={y+6} width={8} height={2} fill="#ef4444" />
        <Rect x={x+7} y={y+8} width={6} height={2} fill="#dc2626" />
        <Rect x={x+8} y={y+10} width={4} height={2} fill="#b91c1c" />
        {/* Блики */}
        <Rect x={x+3} y={y+5} width={1} height={1} fill="#f87171" />
        <Rect x={x+9} y={y+6} width={1} height={1} fill="#f87171" />
      </Group>
    )
  }

  // Используем актуальные размеры экрана
  const currentW = screenDimensions.w
  const currentH = screenDimensions.h

  return (
      <div style={{width: '100vw', height: '100vh'}}>
        <Stage ref={stageRef} width={currentW} height={currentH} className="w-full h-full" style={{objectFit: 'cover', maxWidth: 'none', maxHeight: 'none'}}>
            <Layer>
              {renderBackground()}
              {renderObstacles()}
              {renderBags()}
              {renderPlayer()}
              
              {/* Score - top left */}
              <Group x={10} y={15}>
              
              </Group>

              {/* Lives - top right */}
              <Group x={currentW-300} y={15}>
              <Group x={6} y={6} scaleX={4.5} scaleY={4.5}>
                  {renderPackageIcon()}
                </Group>
                <Text x={85} y={20} text={`${score}/${WIN_SCORE}`} fontSize={28} fontFamily="monospace" fill="#000" fontStyle="bold" />
                <Group x={180} y={6} scaleX={4.5} scaleY={4.5}>
                  {renderHeartIcon()}
                </Group>
                <Text x={258} y={20} text={lives.toString()} fontSize={28} fontFamily="monospace" fill="#000" fontStyle="bold" />
              </Group>
            </Layer>
          </Stage>
          {showStartScreen && (
            <div 
              className="absolute inset-0 flex flex-col items-center justify-center gap-6 bg-black/80 p-4 text-center cursor-pointer"
              style={{ pointerEvents: showStartScreen ? 'auto' : 'none' }}
              onClick={(e) => {
                if (!showStartScreen) return // Дополнительная защита
                e.preventDefault()
                e.stopPropagation()
                start()
              }}
            >
              <div className="text-4xl font-bold text-white mb-4">Pixel Courier</div>
              <div className="text-white text-lg mb-8">Собери {WIN_SCORE} фруктов чтобы победить!</div>
              <div className="text-2xl font-bold text-yellow-400 animate-pulse">TAP TO START</div>
              <div className="text-white text-sm mt-4">Тап для прыжка • Пробел или стрелка вверх</div>
            </div>
          )}
          
          {!running && !showStartScreen && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-white/90 p-4 text-center">
              {won ? (
                <>
                  <div className="text-2xl font-bold text-green-600">🎉 ПОБЕДА! 🎉</div>
                  <div className="text-lg font-semibold">Ты собрал все {WIN_SCORE} фруктов!</div>
                  <div className="text-slate-700 text-sm">Отличная работа, курьер!</div>
                </>
              ) : (
                <>
                  <div className="text-xl font-bold">Game Over</div>
                  <div className="text-slate-700 text-sm px-4">Попробуй снова!</div>
                </>
              )}
              <div className="flex flex-col gap-2 mt-2 w-full max-w-[200px]">
                <button onClick={(e) => { e.stopPropagation(); start(); }} className="w-full py-3 rounded-lg bg-blue-500 text-white font-semibold hover:bg-blue-600">{won ? 'Играть снова' : 'Играть снова'}</button>
              </div>
            </div>
          )}
        </div>
  )
}
