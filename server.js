const express = require('express');
const path = require('path');
const { CardGroup, OddsCalculator } = require('poker-odds-calculator');

const app = express();
const PORT = 8889;

// 蒙特卡洛模拟计算胜率
function monteCarloSimulate(playerHands, communityCards, simulations = 10000) {
  const suits = ['s', 'h', 'c', 'd'];
  const ranks = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
  
  // 生成完整牌堆
  const fullDeck = [];
  suits.forEach(suit => {
    ranks.forEach(rank => {
      fullDeck.push(rank + suit);
    });
  });
  
  // 移除已知的牌（玩家手牌 + 公共牌）
  const knownCards = new Set();
  playerHands.forEach(hand => {
    hand.forEach(card => knownCards.add(card));
  });
  if (communityCards) {
    communityCards.forEach(card => knownCards.add(card));
  }
  
  const remainingDeck = fullDeck.filter(card => !knownCards.has(card));
  const wins = new Array(playerHands.length).fill(0);
  
  // 手牌牌力评估（简化版）
  function evaluateHand(holeCards, board) {
    const allCards = [...holeCards, ...board];
    const rankValues = { '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, 'T': 10, 'J': 11, 'Q': 12, 'K': 13, 'A': 14 };
    
    // 统计每个点数的数量
    const rankCount = {};
    const suitCount = {};
    allCards.forEach(card => {
      const rank = card[0];
      const suit = card[1];
      rankCount[rank] = (rankCount[rank] || 0) + 1;
      suitCount[suit] = (suitCount[suit] || 0) + 1;
    });
    
    // 检查同花
    let isFlush = false;
    let flushSuit = null;
    for (const suit in suitCount) {
      if (suitCount[suit] >= 5) {
        isFlush = true;
        flushSuit = suit;
        break;
      }
    }
    
    // 统计对子、三条、四条
    const quads = [];
    const trips = [];
    const pairs = [];
    
    for (const rank in rankCount) {
      const count = rankCount[rank];
      const rankValue = rankValues[rank];
      if (count === 4) quads.push(rankValue);
      else if (count === 3) trips.push(rankValue);
      else if (count === 2) pairs.push(rankValue);
    }
    
    quads.sort((a, b) => b - a);
    trips.sort((a, b) => b - a);
    pairs.sort((a, b) => b - a);
    
    // 牌型评分
    if (quads.length > 0) return 7000000 + quads[0] * 100;
    if (trips.length > 0 && pairs.length > 0) return 6000000 + trips[0] * 100 + pairs[0];
    if (trips.length >= 2) return 6000000 + trips[0] * 100 + trips[1];
    if (isFlush) return 5000000;
    if (trips.length > 0) return 3000000 + trips[0] * 1000;
    if (pairs.length >= 2) return 2000000 + pairs[0] * 1000 + pairs[1] * 100;
    if (pairs.length === 1) return 1000000 + pairs[0] * 10000;
    
    // 高牌
    let highCardScore = 0;
    const sortedRanks = Object.keys(rankCount).sort((a, b) => rankValues[b] - rankValues[a]);
    sortedRanks.slice(0, 5).forEach((r, i) => {
      highCardScore += rankValues[r] * Math.pow(15, 4 - i);
    });
    return highCardScore;
  }
  
  // 模拟
  for (let i = 0; i < simulations; i++) {
    // 洗牌
    const deck = [...remainingDeck];
    for (let j = deck.length - 1; j > 0; j--) {
      const k = Math.floor(Math.random() * (j + 1));
      [deck[j], deck[k]] = [deck[k], deck[j]];
    }
    
    // 发剩余公共牌
    const finalBoard = [...(communityCards || [])];
    const cardsNeeded = 5 - finalBoard.length;
    for (let j = 0; j < cardsNeeded && deck.length > 0; j++) {
      finalBoard.push(deck.pop());
    }
    
    // 计算每个玩家的牌力
    let bestScore = -1;
    let bestPlayers = [];
    
    playerHands.forEach((hand, index) => {
      const score = evaluateHand(hand, finalBoard);
      if (score > bestScore) {
        bestScore = score;
        bestPlayers = [index];
      } else if (score === bestScore) {
        bestPlayers.push(index);
      }
    });
    
    // 平分胜利
    bestPlayers.forEach(idx => {
      wins[idx] += 1 / bestPlayers.length;
    });
  }
  
  // 计算胜率百分比
  return playerHands.map((hand, index) => ({
    player: index + 1,
    cards: hand.map(card => {
      // 转回前端格式（T -> 10）
      if (card[0] === 'T') {
        return '10' + card[1];
      }
      return card;
    }),
    winRate: parseFloat(((wins[index] / simulations) * 100).toFixed(2))
  }));
}

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.static(path.join(__dirname, 'node_modules/svg-cards')));

// API: 计算胜率
app.post('/api/calculate', (req, res) => {
  const { players, communityCards } = req.body;
  
  try {
    // 转换手牌格式
    const playerCardGroups = players.map(p => {
      // 前端传过来的是 '10d'，需要转成 'Td' 给库
      const cardStrings = p.cards.map(card => {
        if (card.startsWith('10')) {
          return 'T' + card.substring(2); // '10d' -> 'Td'
        }
        return card;
      }).join(' ');
      return CardGroup.fromString(cardStrings);
    });
    
    // 转换公共牌格式
    let board = null;
    if (communityCards && communityCards.length > 0) {
      // 前端传过来的是 '10d'，需要转成 'Td' 给库
      const boardString = communityCards.map(card => {
        if (card.startsWith('10')) {
          return 'T' + card.substring(2); // '10d' -> 'Td'
        }
        return card;
      }).join(' ');
      board = CardGroup.fromString(boardString);
    }
    
    // 计算胜率
    const result = OddsCalculator.calculate(playerCardGroups, board);
    
    // 格式化结果
    let odds = players.map((player, index) => ({
      player: index + 1,
      cards: player.cards,
      winRate: result.equities[index].getEquity() // 直接返回原始值，如 71.38
    }));
    
    // 检测库返回的结果是否异常（所有玩家胜率相同且很低，如 2% vs 2% 或 0% vs 0%）
    const allSameRate = odds.every(o => Math.abs(o.winRate - odds[0].winRate) < 0.1);
    const isLowRate = odds[0].winRate < 50;
    
    if (allSameRate && isLowRate) {
      // 库无法处理的情况（如 QQ vs QQ），使用蒙特卡洛模拟
      console.log('检测到库返回异常结果，启动蒙特卡洛模拟...');
      const playerHands = players.map(p => {
        return p.cards.map(card => {
          // 前端格式转后端格式（10 -> T）
          if (card.startsWith('10')) {
            return 'T' + card.substring(2);
          }
          return card;
        });
      });
      const boardCards = communityCards ? communityCards.map(card => {
        if (card.startsWith('10')) {
          return 'T' + card.substring(2);
        }
        return card;
      }) : [];
      
      odds = monteCarloSimulate(playerHands, boardCards);
    }
    
    res.json({ success: true, data: odds });
  } catch (e) {
    console.error('计算错误:', e);
    res.json({ success: false, message: e.message });
  }
});

// 首页
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 德州概率计算器已启动`);
  console.log(`📍 访问地址：http://localhost:${PORT}`);
  console.log(`🌐 外网访问：http://<服务器 IP>:${PORT}`);
});
