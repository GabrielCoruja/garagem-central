// Como os quatro sistemas, a central tem um banco e um usuário só dela.
db.getSiblingDB('central').createUser({ user: 'central', pwd: 'central', roles: ['readWrite'] });
