class CharacterHero:
    faction = "good"
    def  __init__(self, hp, mp, dmg, defence ):
        self.hp = hp
        self.mp = mp
        self.dmg = dmg
        self.defence = defence
        
        
class CharacterVillan:
    faction = "evil"
    def  __init__(self, hp, mp, dmg, defence, movement ):
        self.hp = hp
        self.mp = mp
        self.dmg = dmg
        self.defence = defence
        self.movement = movement
        
        
        

