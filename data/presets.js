/*
 * Team list presets. Plain global (no modules) so the page works from file://.
 *
 * To add a league: add a key with a `name` and a `teams` array, save, reload.
 * Optional `logos`: { 'Team Name': 'https://image-url' } for thumbnails.
 * The row count of the draft list equals the number of teams in the active list.
 */
window.DRAFT_PRESETS = {
  nfl: {
    name: 'NFL (32)',
    teams: [
      'Arizona Cardinals', 'Atlanta Falcons', 'Baltimore Ravens', 'Buffalo Bills',
      'Carolina Panthers', 'Chicago Bears', 'Cincinnati Bengals', 'Cleveland Browns',
      'Dallas Cowboys', 'Denver Broncos', 'Detroit Lions', 'Green Bay Packers',
      'Houston Texans', 'Indianapolis Colts', 'Jacksonville Jaguars', 'Kansas City Chiefs',
      'Las Vegas Raiders', 'Los Angeles Chargers', 'Los Angeles Rams', 'Miami Dolphins',
      'Minnesota Vikings', 'New England Patriots', 'New Orleans Saints', 'New York Giants',
      'New York Jets', 'Philadelphia Eagles', 'Pittsburgh Steelers', 'San Francisco 49ers',
      'Seattle Seahawks', 'Tampa Bay Buccaneers', 'Tennessee Titans', 'Washington Commanders'
    ],
    // Small logos shown next to team names (256x256 PNGs, linked, not bundled).
    logos: {
      'Arizona Cardinals': 'https://i.ibb.co/8LD5W1vF/Arizona-Cardinals.png',
      'Atlanta Falcons': 'https://i.ibb.co/3y4zhN6R/Atlanta-Falcons.png',
      'Baltimore Ravens': 'https://i.ibb.co/xqtjbN82/Baltimore-Ravens.png',
      'Buffalo Bills': 'https://i.ibb.co/d4TSZsfr/Buffalo-Bills.png',
      'Carolina Panthers': 'https://i.ibb.co/JWK5TCqM/Carolina-Panthers.png',
      'Chicago Bears': 'https://i.ibb.co/SXg15Zw4/Chicago-Bears.png',
      'Cincinnati Bengals': 'https://i.ibb.co/5gYd0mrV/Cincinatti-Bengals.png',
      'Cleveland Browns': 'https://i.ibb.co/twXCtX4S/Cleveland-Browns.png',
      'Dallas Cowboys': 'https://i.ibb.co/r2DFfJRy/Dallas-Cowboys.png',
      'Denver Broncos': 'https://i.ibb.co/QVps5hF/Denver-Broncos.png',
      'Detroit Lions': 'https://i.ibb.co/mCXJsTPQ/Detroit-Lions.png',
      'Green Bay Packers': 'https://i.ibb.co/yFtrwHSZ/Green-Bay-Packers.png',
      'Houston Texans': 'https://i.ibb.co/vvPRqbRg/Houston-Texans.png',
      'Indianapolis Colts': 'https://i.ibb.co/0RTYGRRp/Indianapolis-Colts.png',
      'Jacksonville Jaguars': 'https://i.ibb.co/zWdnnwmh/Jacksonville-Jaguars.png',
      'Kansas City Chiefs': 'https://i.ibb.co/QvkVTFvP/Kansas-City-Chiefs.png',
      'Las Vegas Raiders': 'https://i.ibb.co/k6hpKmY6/Las-Vegas-Raiders.png',
      'Los Angeles Chargers': 'https://i.ibb.co/6RMwJfTP/Los-Angeles-Chargers.png',
      'Los Angeles Rams': 'https://i.ibb.co/Gvb2wmGS/Los-Angeles-Rams.png',
      'Miami Dolphins': 'https://i.ibb.co/k245ZXS8/Miami-Dolphins.png',
      'Minnesota Vikings': 'https://i.ibb.co/fYDMqgdg/Minnesota-Vikings.png',
      'New England Patriots': 'https://i.ibb.co/VyYtCp5/New-England-Patriots.png',
      'New Orleans Saints': 'https://i.ibb.co/GQkmrGcP/New-Orleans-Saints.png',
      'New York Giants': 'https://i.ibb.co/27crgRt9/New-York-Giants.png',
      'New York Jets': 'https://i.ibb.co/3ym8z8JK/New-York-Jets.png',
      'Philadelphia Eagles': 'https://i.ibb.co/DyTsP06/Philadelphia-Eagles.png',
      'Pittsburgh Steelers': 'https://i.ibb.co/cMkx7Tv/Pittsburgh-Steelers.png',
      'San Francisco 49ers': 'https://i.ibb.co/ytVThmP/San-Francisco-49ers.png',
      'Seattle Seahawks': 'https://i.ibb.co/CpYRkVR4/Seattle-Seahawks.png',
      'Tampa Bay Buccaneers': 'https://i.ibb.co/mVG7qb98/Tampa-Bay-Buccaneers.png',
      'Tennessee Titans': 'https://i.ibb.co/mFM85nJc/Tennessee-Titans.png',
      'Washington Commanders': 'https://i.ibb.co/tM0hb3zD/Washington-Commanders.png'
    }
  },
  nba: {
    name: 'NBA (30)',
    teams: [
      'Atlanta Hawks', 'Boston Celtics', 'Brooklyn Nets', 'Charlotte Hornets',
      'Chicago Bulls', 'Cleveland Cavaliers', 'Dallas Mavericks', 'Denver Nuggets',
      'Detroit Pistons', 'Golden State Warriors', 'Houston Rockets', 'Indiana Pacers',
      'LA Clippers', 'Los Angeles Lakers', 'Memphis Grizzlies', 'Miami Heat',
      'Milwaukee Bucks', 'Minnesota Timberwolves', 'New Orleans Pelicans', 'New York Knicks',
      'Oklahoma City Thunder', 'Orlando Magic', 'Philadelphia 76ers', 'Phoenix Suns',
      'Portland Trail Blazers', 'Sacramento Kings', 'San Antonio Spurs', 'Toronto Raptors',
      'Utah Jazz', 'Washington Wizards'
    ]
  },
  mlb: {
    name: 'MLB (30)',
    teams: [
      'Arizona Diamondbacks', 'Athletics', 'Atlanta Braves', 'Baltimore Orioles',
      'Boston Red Sox', 'Chicago Cubs', 'Chicago White Sox', 'Cincinnati Reds',
      'Cleveland Guardians', 'Colorado Rockies', 'Detroit Tigers', 'Houston Astros',
      'Kansas City Royals', 'Los Angeles Angels', 'Los Angeles Dodgers', 'Miami Marlins',
      'Milwaukee Brewers', 'Minnesota Twins', 'New York Mets', 'New York Yankees',
      'Philadelphia Phillies', 'Pittsburgh Pirates', 'San Diego Padres', 'San Francisco Giants',
      'Seattle Mariners', 'St. Louis Cardinals', 'Tampa Bay Rays', 'Texas Rangers',
      'Toronto Blue Jays', 'Washington Nationals'
    ]
  },
  nhl: {
    name: 'NHL (32)',
    teams: [
      'Anaheim Ducks', 'Boston Bruins', 'Buffalo Sabres', 'Calgary Flames',
      'Carolina Hurricanes', 'Chicago Blackhawks', 'Colorado Avalanche', 'Columbus Blue Jackets',
      'Dallas Stars', 'Detroit Red Wings', 'Edmonton Oilers', 'Florida Panthers',
      'Los Angeles Kings', 'Minnesota Wild', 'Montreal Canadiens', 'Nashville Predators',
      'New Jersey Devils', 'New York Islanders', 'New York Rangers', 'Ottawa Senators',
      'Philadelphia Flyers', 'Pittsburgh Penguins', 'San Jose Sharks', 'Seattle Kraken',
      'St. Louis Blues', 'Tampa Bay Lightning', 'Toronto Maple Leafs', 'Utah Mammoth',
      'Vancouver Canucks', 'Vegas Golden Knights', 'Washington Capitals', 'Winnipeg Jets'
    ]
  }
};
