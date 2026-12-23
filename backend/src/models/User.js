const mongoose = require('mongoose')
const bcrypt = require('bcryptjs')

const userSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Name is required'],
    trim: true
  },
  email: {
    type: String,
    required: [true, 'Email is required'],
    unique: true,
    lowercase: true,
    trim: true
  },
  password: {
    type: String,
    required: [true, 'Password is required'],
    select: false
  },
  role: {
    type: String,
    enum: ['user', 'admin'],
    default: 'user'
  },
  isEmailVerified: {
    type: Boolean,
    default: true
  },
  chatBlocked: {
    type: Boolean,
    default: false
  }
}, {
  timestamps: true
})

userSchema.pre('save', async function hashPassword() {
  if (!this.isModified('password')) return
  if (this.$locals.passwordIsHashed) {
    delete this.$locals.passwordIsHashed
    return
  }
  this.password = await bcrypt.hash(this.password, 12)
})

userSchema.methods.setPasswordHash = function setPasswordHash(passwordHash) {
  this.password = passwordHash
  this.$locals.passwordIsHashed = true
}

userSchema.methods.comparePassword = function comparePassword(password) {
  return bcrypt.compare(password, this.password)
}

userSchema.statics.createVerified = async function createVerified({ name, email, passwordHash }) {
  const user = new this({
    name,
    email,
    role: 'user',
    isEmailVerified: true
  })
  user.setPasswordHash(passwordHash)
  return user.save()
}

userSchema.set('toJSON', {
  transform(_document, returnedUser) {
    delete returnedUser.password
    delete returnedUser.__v
    return returnedUser
  }
})

module.exports = mongoose.model('User', userSchema)
