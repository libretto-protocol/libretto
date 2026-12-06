export default {
    counterOne({render}) {
        return `
            <h1>Count up</h1>
            <p>Current count ${render(['counter'])}</p>
            ${render(['increment'])}
            ${render(['reset'])}
            ${render(['homeScene'])}
        `
    },
}
